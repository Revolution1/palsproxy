package core

import (
	"context"
	"errors"
	scommon "github.com/sagernet/sing/common"
	sbuf "github.com/sagernet/sing/common/buf"
	"github.com/sagernet/sing/common/bufio"
	"github.com/xtls/xray-core/common/buf"
	"net"
	"sync/atomic"
	"syscall"

	mux "github.com/sagernet/sing-mux"
	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/xtls/xray-core/common"
	"github.com/xtls/xray-core/common/net/cnc"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/transport"
	"palsproxy/agent/internal/multiplexconfig"
)

type multiplexServer struct {
	service  *mux.Service
	server   *accountProxyServer
	ordinary outbound.Handler
}

// Reuse the diagnostic wrapper's authenticated identity registry. All normal
// traffic is counted after decoding, so multiplex frames/padding never become
// member payload. Diagnostics retain their separate one-use gate and budget.
func attachMultiplex(ctx context.Context, instance *Instance, options *multiplexconfig.Options) error {
	if err := options.Validate(); err != nil {
		return err
	}
	if err := verifyBrutalCapability(ctx, options); err != nil {
		return err
	}
	manager, ok := instance.GetFeature(outbound.ManagerType()).(outbound.Manager)
	if !ok {
		return errors.New("multiplex outbound unavailable")
	}
	gateway, ok := manager.GetHandler("direct").(*probeOutbound)
	if !ok {
		return errors.New("multiplex identity registry unavailable")
	}
	server := gateway.registry
	for _, counter := range server.accounts {
		counter.peers = make(map[string]int)
	}
	service, err := mux.NewService(mux.ServiceOptions{Logger: logger.NOP(), NewStreamContext: func(ctx context.Context, _ net.Conn) context.Context { return ctx }, HandlerEx: &quicForwarder{server: server}, Padding: options.Padding, Brutal: mux.BrutalOptions{Enabled: options.Brutal != nil, SendBPS: options.SendBPS(), ReceiveBPS: options.ReceiveBPS()}})
	if err != nil {
		return errors.New("multiplex service unavailable on this host")
	}
	gateway.multiplex = &multiplexServer{service: service, server: server, ordinary: gateway.Handler}
	instance.muxServer = server
	return nil
}

type multiplexLinkCloser struct{ link *transport.Link }

func (c multiplexLinkCloser) Close() error {
	common.Interrupt(c.link.Reader)
	common.Interrupt(c.link.Writer)
	return nil
}

// Expose the authenticated physical transport to the library's Linux Brutal
// socket configuration without using it for the decoded application IO.
type multiplexTransport struct {
	net.Conn
	physical net.Conn
}

// Satisfy the vector writer before the syscall.Conn optimization. The physical
// FD is for congestion control only: payload must cross Xray/TLS.
func (c *multiplexTransport) WriteVectorised(buffers []*sbuf.Buffer) error {
	return bufio.NewVectorisedWriter(c.Conn).WriteVectorised(buffers)
}

func (c *multiplexTransport) SyscallConn() (syscall.RawConn, error) {
	socket, ok := scommon.Cast[syscall.Conn](c.physical)
	if !ok {
		return nil, errors.New("multiplex physical socket unavailable")
	}
	return socket.SyscallConn()
}

func (h *multiplexServer) dispatch(ctx context.Context, link *transport.Link, inbound *session.Inbound) {
	if !h.server.beginStream() {
		multiplexLinkCloser{link}.Close()
		return
	}
	defer h.server.workers.Done()
	targets := session.OutboundsFromContext(ctx)
	if len(targets) == 0 {
		multiplexLinkCloser{link}.Close()
		return
	}
	target := targets[len(targets)-1].Target
	conn := cnc.NewConnection(cnc.ConnectionOutputMulti(link.Reader), cnc.ConnectionInputMulti(link.Writer), cnc.ConnectionOnClose(multiplexLinkCloser{link}))
	defer conn.Close()
	stop := context.AfterFunc(h.server.ctx, func() { conn.Close() })
	defer stop()
	peer := M.ParseSocksaddr(inbound.Source.NetAddr()).Unwrap()
	ctx = auth.ContextWithUser(ctx, inbound.User.Email)
	if target.Address.String() == mux.Destination.Fqdn && uint16(target.Port) == mux.Destination.Port {
		if target.Network.SystemString() != "tcp" {
			return
		}
		stream := net.Conn(conn)
		if inbound.Conn != nil {
			stream = &multiplexTransport{Conn: conn, physical: inbound.Conn}
		}
		h.service.NewConnectionEx(ctx, stream, peer, mux.Destination, nil)
		return
	}
	if target.Network.SystemString() == "tcp" {
		(&quicForwarder{server: h.server}).NewConnectionEx(ctx, conn, peer, M.ParseSocksaddr(target.NetAddr()), nil)
		return
	}
	// Xray's ordinary UDP link carries metadata in its native packets. Preserve
	// its mature packet codec while sharing the same decoded accounting layer.
	if target.Network.SystemString() == "udp" {
		h.dispatchPackets(ctx, link, peer)
		return
	}
}

func (h *multiplexServer) dispatchPackets(ctx context.Context, link *transport.Link, peer M.Socksaddr) {
	counter, leave, err := (&accountProxyForwarder{server: h.server, peer: peer}).member(ctx)
	if err != nil {
		return
	}
	defer leave()
	h.ordinary.Dispatch(ctx, &transport.Link{Reader: &multiplexReader{Reader: link.Reader, counter: &counter.upload}, Writer: &multiplexWriter{Writer: link.Writer, counter: &counter.download}})
}

type multiplexReader struct {
	buf.Reader
	counter *atomic.Int64
}

func (r *multiplexReader) ReadMultiBuffer() (buf.MultiBuffer, error) {
	data, err := r.Reader.ReadMultiBuffer()
	r.counter.Add(int64(data.Len()))
	return data, err
}

type multiplexWriter struct {
	buf.Writer
	counter *atomic.Int64
}

func (w *multiplexWriter) WriteMultiBuffer(data buf.MultiBuffer) error {
	size := int64(data.Len())
	err := w.Writer.WriteMultiBuffer(data)
	if err == nil {
		w.counter.Add(size)
	}
	return err
}
