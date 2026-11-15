package buf

import (
	"io"
	"sync"
)

// DelayedReadCloser publishes one response body and cancels waiting reads on closure.
type DelayedReadCloser struct {
	Wait chan struct{}
	io.ReadCloser
	mu       sync.Mutex
	closed   bool
	signaled bool
}

func (w *DelayedReadCloser) signal() {
	if !w.signaled {
		close(w.Wait)
		w.signaled = true
	}
}
func (w *DelayedReadCloser) Set(rc io.ReadCloser) {
	w.mu.Lock()
	if w.closed || w.ReadCloser != nil {
		w.mu.Unlock()
		_ = rc.Close()
		return
	}
	w.ReadCloser = rc
	w.signal()
	w.mu.Unlock()
}
func (w *DelayedReadCloser) Read(b []byte) (int, error) {
	<-w.Wait
	w.mu.Lock()
	rc, closed := w.ReadCloser, w.closed
	w.mu.Unlock()
	if closed || rc == nil {
		return 0, io.ErrClosedPipe
	}
	return rc.Read(b)
}
func (w *DelayedReadCloser) Close() error {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		return nil
	}
	w.closed = true
	rc := w.ReadCloser
	w.signal()
	w.mu.Unlock()
	if rc != nil {
		return rc.Close()
	}
	return nil
}
