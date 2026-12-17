package core

import (
	"errors"
	"io"
	"net"
	"palsproxy/agent/internal/diagnostics"
	"sync/atomic"
	"syscall"
)

type nodeObserver struct {
	store          *diagnostics.Store
	node, protocol string
	revision       uint64
}

// Listeners can already have accepted a connection when Apply returns.
type observerSlot struct{ atomic.Pointer[nodeObserver] }

func (i *Instance) observe(o *nodeObserver) {
	i.observer.Store(o)
	for _, server := range []*accountProxyServer{i.accountProxy, i.muxServer} {
		if server != nil {
			server.observer.Store(o)
		}
	}
}

func (s *observerSlot) notify(code string, err error) {
	o := s.Load()
	if o == nil {
		return
	}
	switch code {
	case "connection_opened", "outbound_connected", "outbound_failed", "handshake_failed", "reality_failed":
	default:
		return
	}
	e := diagnostics.Event{Code: code, Node: o.node, Protocol: o.protocol, Revision: o.revision}
	if err != nil {
		var dns *net.DNSError
		var network net.Error
		switch {
		case errors.As(err, &dns):
			e.Reason = "dns"
		case errors.As(err, &network) && network.Timeout():
			e.Reason = "timeout"
		case errors.Is(err, syscall.ECONNREFUSED):
			e.Reason = "refused"
		case errors.Is(err, syscall.ECONNRESET):
			e.Reason = "reset"
		case errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF):
			e.Reason = "interrupted"
		}
	}
	o.store.Record(e)
}
