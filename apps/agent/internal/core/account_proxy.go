package core

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
	"sync"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/buf"
	"github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"github.com/xtls/xray-core/common/protocol"
)

type memberProxyCounter struct {
	xrayUser     *protocol.MemoryUser
	xrayTag      string
	transportID  string
	sessions     accessSessions
	probeRevoked atomic.Bool
	probeCancel  context.CancelFunc
	probe        *probeidentity.Profile
	probeUsed    atomic.Bool
	id           string
	upload       atomic.Int64
	download     atomic.Int64
	mu           sync.Mutex
	peers        map[string]int
}

type accountProxyServer struct {
	transportUsers          map[string]*memberProxyCounter
	observer                observerSlot
	installProbeUser        func(probeidentity.Profile) error
	removeProbeUser         func(string) error
	configuredAuthenticator *auth.Authenticator
	refreshUsers            func([]auth.User) error
	identities              map[string][16]byte
	probeMu                 sync.RWMutex
	probes                  map[string]*memberProxyCounter
	retiredProbes           map[string]time.Time
	probeAuthenticator      *auth.Authenticator
	dial                    func(context.Context, string, string) (net.Conn, error)
	stopTransport           func()
	streamMu                sync.Mutex
	closing                 bool
	listener                net.Listener
	ctx                     context.Context
	cancel                  context.CancelFunc
	accounts                map[string]*memberProxyCounter
	workers                 sync.WaitGroup
}

func (s *accountProxyServer) accept(serve func(net.Conn)) {
	defer s.workers.Done()
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			return
		}
		s.workers.Add(1)
		go func() {
			defer s.workers.Done()
			defer conn.Close()
			stop := context.AfterFunc(s.ctx, func() { conn.Close() })
			defer stop()
			_ = conn.SetDeadline(time.Now().Add(15 * time.Second))
			// Never expose library authentication errors.
			serve(conn)
		}()
	}
}

func (s *accountProxyServer) Close() error {
	s.streamMu.Lock()
	s.closing = true
	s.streamMu.Unlock()
	s.cancel()
	if s.listener != nil {
		_ = s.listener.Close()
	}
	if s.stopTransport != nil {
		s.stopTransport()
	}
	s.workers.Wait()
	return nil
}

func (s *accountProxyServer) sample() []MemberUsage {
	s.probeMu.RLock()
	defer s.probeMu.RUnlock()
	result := make([]MemberUsage, 0, len(s.accounts))
	for _, counter := range s.accounts {
		if counter.probe != nil {
			continue
		}
		counter.mu.Lock()
		active := len(counter.peers)
		counter.mu.Unlock()
		result = append(result, MemberUsage{counter.id, counter.upload.Load(), counter.download.Load(), active})
	}
	return result
}

type accountProxyForwarder struct {
	peer    M.Socksaddr
	server  *accountProxyServer
	control net.Conn
}

func (h *accountProxyForwarder) member(ctx context.Context) (*memberProxyCounter, func(), error) {
	username, ok := auth.UserFromContext[string](ctx)
	counter := h.server.account(username)
	if !ok || counter == nil {
		return nil, nil, errors.New("proxy member unavailable")
	}
	source := h.peer
	if h.control != nil {
		_ = h.control.SetDeadline(time.Time{})
		source = M.SocksaddrFromNet(h.control.RemoteAddr())
	}
	peer := source.Unwrap().Addr
	if !peer.IsValid() {
		return nil, nil, errors.New("proxy peer unavailable")
	}
	if counter.probe != nil || peer.IsLoopback() {
		return counter, func() {}, nil
	}
	address := peer.String()
	counter.mu.Lock()
	counter.peers[address]++
	counter.mu.Unlock()
	return counter, func() {
		counter.mu.Lock()
		defer counter.mu.Unlock()
		counter.peers[address]--
		if counter.peers[address] == 0 {
			delete(counter.peers, address)
		}
	}, nil
}

func (h *accountProxyForwarder) NewConnection(ctx context.Context, conn net.Conn, metadata M.Metadata) error {
	counter, leave, err := h.member(ctx)
	if err != nil {
		return err
	}
	defer leave()
	ctx, cancelConn := context.WithCancel(ctx)
	defer cancelConn()
	done, ok := counter.sessions.register(func() {
		cancelConn()
		_ = conn.Close()
		if h.control != nil {
			_ = h.control.Close()
		}
	})
	if !ok {
		return errors.New("access retired")
	}
	defer done()
	if counter.probe != nil {
		destination := metadata.Destination.Unwrap()
		if counter.probeRevoked.Load() || destination.Fqdn != "" || !counter.probe.Allows(netip.AddrPortFrom(destination.Addr, destination.Port), time.Now()) || !counter.probeUsed.CompareAndSwap(false, true) {
			failure := errors.New("probe destination or identity unavailable")
			_ = N.ReportHandshakeFailure(conn, failure)
			return failure
		}
		deadline := time.Now().Add(probeidentity.MaxConnectionTime)
		if counter.probe.ExpiresAt.Before(deadline) {
			deadline = counter.probe.ExpiresAt
		}
		counter.mu.Lock()
		if counter.probeRevoked.Load() {
			counter.mu.Unlock()
			failure := errors.New("probe identity revoked")
			_ = N.ReportHandshakeFailure(conn, failure)
			return failure
		}
		var cancel context.CancelFunc
		ctx, cancel = context.WithDeadline(ctx, deadline)
		counter.probeCancel = cancel
		counter.mu.Unlock()
		defer func() { cancel(); counter.mu.Lock(); counter.probeCancel = nil; counter.mu.Unlock() }()
		_ = conn.SetDeadline(deadline)
	}
	dial := h.server.dial
	if dial == nil {
		dial = (&net.Dialer{Timeout: 10 * time.Second}).DialContext
	}
	h.server.observer.notify("connection_opened", nil)
	upstream, err := dial(ctx, "tcp", metadata.Destination.String())
	if ctx.Err() == nil {
		if err != nil {
			h.server.observer.notify("outbound_failed", err)
		} else {
			h.server.observer.notify("outbound_connected", nil)
		}
	}
	if err != nil {
		failure := errors.New("proxy destination unavailable")
		_ = N.ReportHandshakeFailure(conn, failure)
		return failure
	}
	defer upstream.Close()
	if err := N.ReportConnHandshakeSuccess(conn, upstream); err != nil {
		return errors.New("proxy response unavailable")
	}
	counted := net.Conn(&accountCountedConn{Conn: conn, counter: counter})
	if counter.probe != nil {
		counted = &probeLimitedConn{Conn: counted, readRemaining: probeidentity.MaxBytes, writeRemaining: probeidentity.MaxBytes}
	}
	return bufio.CopyConn(ctx, counted, upstream)
}

func (h *accountProxyForwarder) NewPacketConnection(ctx context.Context, conn N.PacketConn, metadata M.Metadata) error {
	bound, err := bindSocksPackets(conn, h.control.RemoteAddr(), metadata.Destination)
	if err != nil {
		return err
	}
	defer bound.Close()
	return h.forwardPackets(ctx, bound)
}

func (h *accountProxyForwarder) forwardPackets(ctx context.Context, bound N.PacketConn) error {
	counter, leave, err := h.member(ctx)
	if err != nil {
		return err
	}
	defer leave()
	if counter.probe != nil {
		return errors.New("probe datagrams are disabled")
	}
	upstream, err := net.ListenUDP("udp", nil)
	if err != nil {
		return errors.New("proxy packet transport unavailable")
	}
	defer upstream.Close()
	done, ok := counter.sessions.register(func() {
		_ = upstream.Close()
		_ = bound.Close()
		if h.control != nil {
			_ = h.control.Close()
		}
	})
	if !ok {
		return errors.New("access retired")
	}
	defer done()
	client := &socksPacketBuffer{PacketConn: &accountCountedPackets{PacketConn: bound, counter: counter}}
	remote := &socksPacketBuffer{PacketConn: bufio.NewPacketConn(upstream)}
	return bufio.CopyPacketConn(ctx, client, remote)
}

type accountCountedConn struct {
	net.Conn
	counter *memberProxyCounter
}

func (c *accountCountedConn) Read(data []byte) (int, error) {
	count, err := c.Conn.Read(data)
	c.counter.upload.Add(int64(count))
	return count, err
}
func (c *accountCountedConn) Write(data []byte) (int, error) {
	count, err := c.Conn.Write(data)
	c.counter.download.Add(int64(count))
	return count, err
}

type accountCountedPackets struct {
	N.PacketConn
	counter *memberProxyCounter
}

func (c *accountCountedPackets) ReadPacket(buffer *buf.Buffer) (M.Socksaddr, error) {
	destination, err := c.PacketConn.ReadPacket(buffer)
	if err == nil {
		c.counter.upload.Add(int64(buffer.Len()))
	}
	return destination, err
}
func (c *accountCountedPackets) WritePacket(buffer *buf.Buffer, destination M.Socksaddr) error {
	count := buffer.Len()
	err := c.PacketConn.WritePacket(buffer, destination)
	if err == nil {
		c.counter.download.Add(int64(count))
	}
	return err
}

func (c *accountCountedPackets) FrontHeadroom() int { return N.CalculateFrontHeadroom(c.PacketConn) }

func (s *accountProxyServer) beginStream() bool {
	s.streamMu.Lock()
	defer s.streamMu.Unlock()
	if s.closing {
		return false
	}
	s.workers.Add(1)
	return true
}

func (s *accountProxyServer) authenticator() *auth.Authenticator {
	s.probeMu.RLock()
	defer s.probeMu.RUnlock()
	return s.configuredAuthenticator
}

func (s *accountProxyServer) instance(cancel context.CancelFunc) *Instance {
	instance := &Instance{cancel: cancel, accountProxy: s}
	instance.changeUsers = func(old, next []nodeconfig.Member, cut func() error) error {
		return s.updateAccess(old, next, cut, func(_, _ []nodeconfig.Member) error {
			users := make([]auth.User, 0, len(next))
			if s.identities != nil {
				clear(s.identities)
			}
			for _, m := range next {
				users = append(users, auth.User{Username: accessKey(m), Password: m.Password})
				if s.identities != nil {
					value, err := uuid.Parse(m.UUID)
					if err != nil {
						return errors.New("invalid access identity")
					}
					s.identities[m.ID] = value
				}
			}
			s.configuredAuthenticator = auth.NewAuthenticator(users)
			if s.refreshUsers != nil {
				return s.refreshUsers(users)
			}
			return nil
		})
	}
	return instance
}
