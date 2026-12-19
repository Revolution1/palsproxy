package core

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/sagernet/sing-quic/hysteria2"
	"github.com/sagernet/sing-quic/tuic"
	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
)

type Hysteria2 struct {
	Transport             TLSNode
	SendBPS, ReceiveBPS   uint64
	IgnoreClientBandwidth bool
	SalamanderPassword    string
}

type TUICMember struct{ ID, UUID, Password string }
type TUIC struct {
	ALPN              []string
	Transport         TLSNode
	Accounts          []TUICMember
	CongestionControl string
}

type quicProxyService interface {
	Start(net.PacketConn) error
	Close() error
}

func StartHysteria2(input Hysteria2) (*Instance, error) {
	if len(input.SalamanderPassword) > 512 || input.SendBPS > 1<<50 || input.ReceiveBPS > 1<<50 {
		return nil, errors.New("invalid Hysteria2 settings")
	}
	return startQUICProxy(input.Transport, func(ctx context.Context, handler *quicForwarder, config *standardTLSConfig) (quicProxyService, error) {
		service, err := hysteria2.NewService[string](hysteria2.ServiceOptions{Context: ctx, Logger: logger.NOP(), TLSConfig: config, SendBPS: input.SendBPS, ReceiveBPS: input.ReceiveBPS, IgnoreClientBandwidth: input.IgnoreClientBandwidth, SalamanderPassword: input.SalamanderPassword, UDPTimeout: time.Minute, Handler: handler})
		if err != nil {
			return nil, err
		}
		ids, passwords := make([]string, len(input.Transport.Members)), make([]string, len(input.Transport.Members))
		for index, member := range input.Transport.Members {
			ids[index] = member.ID
			passwords[index] = member.Password
		}
		service.UpdateUsers(handler.server.transportNames(ids), passwords)
		handler.server.configureProbeUsers(memberProbeUsers(input.Transport.Members), func(values []auth.User) error {
			ids, passwords := splitProbeUsers(values)
			service.UpdateUsers(handler.server.transportNames(ids), passwords)
			return nil
		})
		return service, nil
	})
}

func StartTUIC(input TUIC) (*Instance, error) {
	if !nodeconfig.ValidTUICALPN(input.ALPN) {
		return nil, errors.New("invalid TUIC ALPN")
	}
	if len(input.Transport.Members) != 0 {
		return nil, errors.New("TUIC requires explicit authenticated accounts")
	}
	transport := input.Transport
	ids, passwords := make([]string, len(input.Accounts)), make([]string, len(input.Accounts))
	identities := make([][16]byte, len(input.Accounts))
	seen := make(map[uuid.UUID]bool)
	for index, account := range input.Accounts {
		identity, err := uuid.Parse(account.UUID)
		if err != nil || identity.String() != account.UUID || identity == uuid.Nil || account.UUID == account.ID || seen[identity] {
			return nil, errors.New("invalid or duplicate TUIC identity")
		}
		seen[identity] = true
		ids[index], passwords[index], identities[index] = account.ID, account.Password, identity
		transport.Members = append(transport.Members, Member{ID: account.ID, Password: account.Password})
	}
	return startQUICProxy(transport, func(ctx context.Context, handler *quicForwarder, config *standardTLSConfig) (quicProxyService, error) {
		protocols := input.ALPN
		if len(protocols) == 0 {
			protocols = []string{"h3"}
		}
		config.SetNextProtos(append([]string(nil), protocols...))
		service, err := tuic.NewService[string](tuic.ServiceOptions{Context: ctx, Logger: logger.NOP(), TLSConfig: config, CongestionControl: input.CongestionControl, UDPTimeout: time.Minute, Handler: handler})
		if err != nil {
			return nil, err
		}
		service.UpdateUsers(handler.server.transportNames(ids), identities, passwords)
		baseUUIDs := map[string][16]byte{}
		for i, id := range ids {
			baseUUIDs[id] = identities[i]
		}
		handler.server.identities = baseUUIDs
		handler.server.configureProbeUsers(memberProbeUsers(transport.Members), func(values []auth.User) error {
			names, secrets := splitProbeUsers(values)
			next := make([][16]byte, len(values))
			for i, u := range values {
				id, ok := baseUUIDs[u.Username]
				if !ok {
					parsed, err := uuid.Parse(probeidentity.UUID(u.Password))
					if err != nil {
						return errors.New("invalid diagnostic identity")
					}
					id = parsed
				}
				next[i] = id
			}
			service.UpdateUsers(handler.server.transportNames(names), next, secrets)
			return nil
		})
		return service, nil
	})
}

func startQUICProxy(transport TLSNode, create func(context.Context, *quicForwarder, *standardTLSConfig) (quicProxyService, error)) (*Instance, error) {
	if len(transport.Members) == 0 {
		return nil, errors.New("QUIC proxy requires authenticated members")
	}
	if _, err := memberClients(transport.Listen, transport.Port, transport.Members); err != nil {
		return nil, err
	}
	if transport.Network != "" || transport.WebSocketPath != "" || transport.WebSocketHost != "" {
		return nil, errors.New("QUIC proxy cannot include TCP transport settings")
	}
	if _, err := control.ValidateCertificate(transport.Certificate, transport.PrivateKey, transport.ServerName, transport.Roots, time.Now()); err != nil {
		return nil, err
	}
	certificate, err := tls.X509KeyPair(transport.Certificate, transport.PrivateKey)
	if err != nil {
		return nil, errors.New("invalid QUIC certificate")
	}
	ctx, cancel := context.WithCancel(context.Background())
	server := &accountProxyServer{ctx: ctx, cancel: cancel, accounts: make(map[string]*memberProxyCounter)}
	for _, member := range transport.Members {
		server.accounts[member.ID] = &memberProxyCounter{id: member.ID, peers: make(map[string]int)}
	}
	config := &standardTLSConfig{config: &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{certificate}}}
	service, err := create(ctx, &quicForwarder{server: server}, config)
	if err != nil {
		cancel()
		return nil, errors.New("invalid QUIC service settings")
	}
	address := net.JoinHostPort(transport.Listen, strconv.Itoa(int(transport.Port)))
	packet, err := net.ListenPacket("udp", address)
	if err != nil {
		cancel()
		service.Close()
		return nil, errors.New("unable to start QUIC listener")
	}
	server.stopTransport = func() { service.Close(); packet.Close() }
	if err := service.Start(packet); err != nil {
		server.Close()
		return nil, errors.New("unable to start QUIC protocol")
	}
	return server.instance(cancel), nil
}

type quicForwarder struct{ server *accountProxyServer }

func (h *quicForwarder) NewConnectionEx(ctx context.Context, conn net.Conn, source, destination M.Socksaddr, _ N.CloseHandlerFunc) {
	defer conn.Close()
	if !h.server.beginStream() {
		return
	}
	defer h.server.workers.Done()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	forward := &accountProxyForwarder{server: h.server, peer: source}
	_ = forward.NewConnection(ctx, conn, M.Metadata{Source: source, Destination: destination})
}
func (h *quicForwarder) NewPacketConnectionEx(ctx context.Context, conn N.PacketConn, source, _ M.Socksaddr, _ N.CloseHandlerFunc) {
	defer conn.Close()
	if !h.server.beginStream() {
		return
	}
	defer h.server.workers.Done()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	forward := &accountProxyForwarder{server: h.server, peer: source}
	_ = forward.forwardPackets(ctx, conn)
}
