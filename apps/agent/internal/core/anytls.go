package core

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"strconv"
	"time"

	anytls "github.com/anytls/sing-anytls"
	"github.com/anytls/sing-anytls/padding"
	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"palsproxy/agent/internal/anytlspadding"
	"palsproxy/agent/internal/control"
)

type AnyTLS struct {
	Transport     TLSNode
	PaddingScheme string
}
type anyTLSControlKey struct{}

func StartAnyTLS(input AnyTLS) (*Instance, error) {
	transport := input.Transport
	if len(transport.Members) == 0 {
		return nil, errors.New("AnyTLS requires authenticated members")
	}
	if _, err := memberClients(transport.Listen, transport.Port, transport.Members); err != nil {
		return nil, err
	}
	if transport.Network != "" && transport.Network != "tcp" || transport.WebSocketPath != "" || transport.WebSocketHost != "" {
		return nil, errors.New("AnyTLS requires TCP transport")
	}
	if !anytlspadding.Valid(input.PaddingScheme) {
		return nil, errors.New("invalid AnyTLS padding scheme")
	}
	if _, err := control.ValidateCertificate(transport.Certificate, transport.PrivateKey, transport.ServerName, transport.Roots, time.Now()); err != nil {
		return nil, err
	}
	certificate, err := tls.X509KeyPair(transport.Certificate, transport.PrivateKey)
	if err != nil {
		return nil, errors.New("invalid AnyTLS certificate")
	}
	ctx, cancel := context.WithCancel(context.Background())
	server := &accountProxyServer{ctx: ctx, cancel: cancel, accounts: make(map[string]*memberProxyCounter)}
	users := make([]anytls.User, len(transport.Members))
	for index, member := range transport.Members {
		users[index] = anytls.User{Name: member.ID, Password: member.Password}
		server.accounts[member.ID] = &memberProxyCounter{id: member.ID, peers: make(map[string]int)}
	}
	scheme := padding.DefaultPaddingScheme
	if input.PaddingScheme != "" {
		scheme = []byte(input.PaddingScheme)
	}
	service, err := anytls.NewService(anytls.ServiceConfig{Users: users, PaddingScheme: scheme, Handler: &anyTLSForwarder{server: server}, Logger: logger.NOP()})
	if err != nil {
		cancel()
		return nil, errors.New("invalid AnyTLS service settings")
	}
	base := make([]auth.User, len(users))
	for i, u := range users {
		base[i] = auth.User{Username: u.Name, Password: u.Password}
	}
	server.configureProbeUsers(base, func(values []auth.User) error {
		next := make([]anytls.User, len(values))
		for i, u := range values {
			next[i] = anytls.User{Name: u.Username, Password: u.Password}
		}
		service.UpdateUsers(next)
		return nil
	})
	listener, err := tls.Listen("tcp", net.JoinHostPort(transport.Listen, strconv.Itoa(int(transport.Port))), &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{certificate}})
	if err != nil {
		cancel()
		return nil, errors.New("unable to start AnyTLS listener")
	}
	server.listener = listener
	server.workers.Add(1)
	go server.accept(func(conn net.Conn) {
		connectionContext := context.WithValue(ctx, anyTLSControlKey{}, conn)
		_ = service.NewConnection(connectionContext, conn, M.SocksaddrFromNet(conn.RemoteAddr()), nil)
	})
	return &Instance{cancel: cancel, accountProxy: server}, nil
}

type anyTLSForwarder struct{ server *accountProxyServer }

func (h *anyTLSForwarder) NewConnectionEx(ctx context.Context, stream net.Conn, source, destination M.Socksaddr, _ N.CloseHandlerFunc) {
	defer stream.Close()
	if !h.server.beginStream() {
		return
	}
	defer h.server.workers.Done()
	control, ok := ctx.Value(anyTLSControlKey{}).(net.Conn)
	if !ok {
		return
	}
	stop := context.AfterFunc(ctx, func() { stream.Close() })
	defer stop()
	forward := &accountProxyForwarder{server: h.server, control: control}
	if isUDPOverTCP(destination) {
		_ = forward.forwardUDPOverTCP(ctx, stream, destination)
		return
	}
	_ = forward.NewConnection(ctx, stream, M.Metadata{Source: source, Destination: destination})
}
