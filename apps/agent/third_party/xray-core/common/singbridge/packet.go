package singbridge

import (
	"context"
	"io"
	"sync"
	"time"

	B "github.com/sagernet/sing/common/buf"
	"github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/xtls/xray-core/common"
	"github.com/xtls/xray-core/common/buf"
	"github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/transport"
)

func CopyPacketConn(ctx context.Context, inboundConn net.Conn, link *transport.Link, destination net.Destination, serverConn net.PacketConn) error {
	conn := &PacketConnWrapper{
		Reader: link.Reader,
		Writer: link.Writer,
		Dest:   destination,
		Conn:   inboundConn,
	}
	return ReturnError(bufio.CopyPacketConn(ctx, conn, bufio.NewPacketConn(serverConn)))
}

type PacketConnWrapper struct {
	stateOnce sync.Once
	closeOnce sync.Once
	readMu    sync.Mutex
	done      chan struct{}
	buf.Reader
	buf.Writer
	net.Conn
	Dest   net.Destination
	cached buf.MultiBuffer
}

// This ReadPacket implemented a timeout to avoid goroutine leak like PipeConnWrapper.Read()
// as a temporarily solution
func (w *PacketConnWrapper) ReadPacket(buffer *B.Buffer) (M.Socksaddr, error) {
	w.stateOnce.Do(func() { w.done = make(chan struct{}) })
	w.readMu.Lock()
	defer w.readMu.Unlock()
	select {
	case <-w.done:
		return M.Socksaddr{}, io.ErrClosedPipe
	default:
	}
	readDone := make(chan struct{})
	defer close(readDone)
	if w.cached != nil {
		mb, bb := buf.SplitFirst(w.cached)
		if bb == nil {
			w.cached = nil
		} else {
			buffer.Write(bb.Bytes())
			w.cached = mb
			var destination net.Destination
			if bb.UDP != nil {
				destination = *bb.UDP
			} else {
				destination = w.Dest
			}
			bb.Release()
			return ToSocksaddr(destination), nil
		}
	}

	// timeout
	type readResult struct {
		mb  buf.MultiBuffer
		err error
	}
	c := make(chan readResult)
	go func() {
		mb, err := w.ReadMultiBuffer()
		select {
		case c <- readResult{mb: mb, err: err}:
		case <-readDone:
			buf.ReleaseMulti(mb)
		}
	}()
	var mb buf.MultiBuffer
	select {
	case <-w.done:
		return M.Socksaddr{}, io.ErrClosedPipe
	case <-time.After(60 * time.Second):
		common.Close(w.Reader)
		common.Interrupt(w.Reader)
		return M.Socksaddr{}, buf.ErrReadTimeout
	case result := <-c:
		if result.err != nil {
			buf.ReleaseMulti(result.mb)
			return M.Socksaddr{}, result.err
		}
		mb = result.mb
	}

	nb, bb := buf.SplitFirst(mb)
	if bb == nil {
		return M.Socksaddr{}, nil
	} else {
		buffer.Write(bb.Bytes())
		w.cached = nb
		var destination net.Destination
		if bb.UDP != nil {
			destination = *bb.UDP
		} else {
			destination = w.Dest
		}
		bb.Release()
		return ToSocksaddr(destination), nil
	}
}

func (w *PacketConnWrapper) WritePacket(buffer *B.Buffer, destination M.Socksaddr) error {
	vBuf := buf.New()
	vBuf.Write(buffer.Bytes())
	endpoint := ToDestination(destination, net.Network_UDP)
	vBuf.UDP = &endpoint
	return w.Writer.WriteMultiBuffer(buf.MultiBuffer{vBuf})
}

func (w *PacketConnWrapper) Close() error {
	w.stateOnce.Do(func() { w.done = make(chan struct{}) })
	w.closeOnce.Do(func() {
		close(w.done)
		common.Close(w.Reader)
		common.Interrupt(w.Reader)
		w.readMu.Lock()
		defer w.readMu.Unlock()
		buf.ReleaseMulti(w.cached)
		w.cached = nil
	})
	return nil
}
