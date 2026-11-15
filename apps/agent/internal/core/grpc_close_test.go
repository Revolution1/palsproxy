package core

import (
	"context"
	"io"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/xtls/xray-core/common/buf"
	"github.com/xtls/xray-core/transport/internet/grpc/encoding"
)

type blockedGRPCSend struct {
	ctx     context.Context
	entered chan struct{}
	sending atomic.Bool
	closes  atomic.Int32
	overlap atomic.Bool
}

func (s *blockedGRPCSend) send() error {
	s.sending.Store(true)
	close(s.entered)
	<-s.ctx.Done()
	s.sending.Store(false)
	return s.ctx.Err()
}
func (s *blockedGRPCSend) CloseSend() error {
	if s.sending.Load() {
		s.overlap.Store(true)
	}
	s.closes.Add(1)
	return nil
}

type blockedHunk struct {
	encoding.HunkConn
	*blockedGRPCSend
}

func (s blockedHunk) Send(*encoding.Hunk) error { return s.send() }

type blockedMultiHunk struct {
	encoding.MultiHunkConn
	*blockedGRPCSend
}

func (s blockedMultiHunk) Send(*encoding.MultiHunk) error { return s.send() }

// A flow-controlled Send must unblock before CloseSend, even with concurrent
// Close calls from the connection's input, output and cancellation hooks.
func TestGRPCCloseCancelsBlockedSend(t *testing.T) {
	for _, multi := range []bool{false, true} {
		name := "hunk"
		if multi {
			name = "multi-hunk"
		}
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			s := &blockedGRPCSend{ctx: ctx, entered: make(chan struct{})}
			var write func() error
			var closer io.Closer
			if multi {
				h := encoding.NewMultiHunkReadWriter(blockedMultiHunk{blockedGRPCSend: s}, cancel)
				closer = h
				write = func() error {
					b := buf.New()
					_, _ = b.Write([]byte("test"))
					return h.WriteMultiBuffer(buf.MultiBuffer{b})
				}
			} else {
				h := encoding.NewHunkReadWriter(blockedHunk{blockedGRPCSend: s}, cancel)
				closer = h
				write = func() error { _, err := h.Write([]byte("test")); return err }
			}
			sent := make(chan error, 1)
			go func() { sent <- write() }()
			select {
			case <-s.entered:
			case <-time.After(time.Second):
				t.Fatal("send did not start")
			}
			var wg sync.WaitGroup
			for i := 0; i < 8; i++ {
				wg.Add(1)
				go func() { defer wg.Done(); _ = closer.Close() }()
			}
			closed := make(chan struct{})
			go func() { wg.Wait(); close(closed) }()
			select {
			case <-closed:
			case <-time.After(time.Second):
				t.Fatal("close blocked behind send")
			}
			if err := <-sent; err == nil {
				t.Fatal("cancelled send succeeded")
			}
			if s.overlap.Load() || s.closes.Load() != 1 {
				t.Fatalf("close overlap=%v count=%d", s.overlap.Load(), s.closes.Load())
			}
			if err := write(); err != io.ErrClosedPipe {
				t.Fatalf("write after close: %v", err)
			}
		})
	}
}
