package core

import (
	"context"
	"net"
	"sync"

	"github.com/sagernet/quic-go"
	"github.com/sagernet/quic-go/http3"
	qtls "github.com/sagernet/sing-quic"
)

// The protocol service closes its listener, while QUIC leaves accepted sessions
// alive. Track sessions so a Fleet replacement explicitly disconnects clients.
type managedQUICListener struct {
	qtls.Listener
	mu          sync.Mutex
	closed      bool
	connections map[*quic.Conn]struct{}
}

func (l *managedQUICListener) Accept(ctx context.Context) (*quic.Conn, error) {
	conn, err := l.Listener.Accept(ctx)
	if err != nil {
		return nil, err
	}
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		_ = conn.CloseWithError(0, "configuration changed")
		return nil, net.ErrClosed
	}
	l.connections[conn] = struct{}{}
	l.mu.Unlock()
	context.AfterFunc(conn.Context(), func() {
		l.mu.Lock()
		delete(l.connections, conn)
		l.mu.Unlock()
	})
	return conn, nil
}

func (l *managedQUICListener) Close() error {
	l.mu.Lock()
	l.closed = true
	connections := make([]*quic.Conn, 0, len(l.connections))
	for conn := range l.connections {
		connections = append(connections, conn)
	}
	l.mu.Unlock()
	for _, conn := range connections {
		_ = conn.CloseWithError(0, "configuration changed")
	}
	return l.Listener.Close()
}

func (c *standardTLSConfig) Listen(conn net.PacketConn, config *quic.Config) (qtls.Listener, error) {
	listener, err := quic.Listen(conn, c.config, config)
	if err != nil {
		return nil, err
	}
	return &managedQUICListener{Listener: listener, connections: make(map[*quic.Conn]struct{})}, nil
}

func (c *standardTLSConfig) ListenEarly(conn net.PacketConn, config *quic.Config) (qtls.EarlyListener, error) {
	listener, err := quic.ListenEarly(conn, c.config, config)
	if err != nil {
		return nil, err
	}
	return &managedQUICListener{Listener: listener, connections: make(map[*quic.Conn]struct{})}, nil
}

func (c *standardTLSConfig) ConfigureHTTP3() { http3.ConfigureTLSConfig(c.config) }
