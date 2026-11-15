package core

import (
	"context"
	"crypto/tls"
	"fmt"
	"github.com/xtls/xray-core/transport/internet/splithttp"
	"golang.org/x/net/http2"
	"io"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestXHTTPCloseTerminatesAcceptedHTTP2(t *testing.T) {
	reservation, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reservation.Addr().(*net.TCPAddr).Port)
	reservation.Close()
	server, err := StartVLESS(VLESS{TLSNode: TLSNode{Listen: "127.0.0.1", Port: port, DisableTLS: true, Network: "xhttp", XHTTPPath: "/friends", XHTTPMode: "packet-up", Members: []Member{{ID: "alice", Password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}}}})
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	var dials atomic.Int32
	transport := &http2.Transport{AllowHTTP: true, DialTLSContext: func(ctx context.Context, network, address string, _ *tls.Config) (net.Conn, error) {
		dials.Add(1)
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: time.Second}
	url := fmt.Sprintf("http://127.0.0.1:%d/not-the-node-route", port)
	for i := 0; i < 2; i++ {
		response, err := client.Get(url)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, response.Body)
		response.Body.Close()
		if response.StatusCode != 404 {
			t.Fatal("expected route rejection")
		}
	}
	if dials.Load() != 1 {
		t.Fatal("test did not retain the accepted HTTP/2 connection")
	}
	if err := server.Close(); err != nil {
		t.Fatal(err)
	}
	response, err := client.Get(url)
	if err == nil {
		response.Body.Close()
		t.Fatal("closed XHTTP core still serves an accepted HTTP/2 connection")
	}
}

type countedXHTTPBody struct {
	io.ReadCloser
	closes atomic.Int32
}

func (b *countedXHTTPBody) Close() error { b.closes.Add(1); return b.ReadCloser.Close() }
func TestXHTTPBodyHandoffAndQueueClose(t *testing.T) {
	t.Run("late body is closed once", func(t *testing.T) {
		w := &splithttp.WaitReadCloser{Wait: make(chan struct{})}
		finished := make(chan error, 1)
		go func() { _, err := w.Read(make([]byte, 1)); finished <- err }()
		var wg sync.WaitGroup
		for i := 0; i < 8; i++ {
			wg.Add(1)
			go func() { defer wg.Done(); _ = w.Close() }()
		}
		wg.Wait()
		reader, writer := io.Pipe()
		defer writer.Close()
		body := &countedXHTTPBody{ReadCloser: reader}
		w.Set(body)
		if body.closes.Load() != 1 {
			t.Fatal("late body leaked or closed repeatedly")
		}
		select {
		case err := <-finished:
			if err != io.ErrClosedPipe {
				t.Fatal(err)
			}
		case <-time.After(time.Second):
			t.Fatal("read stuck")
		}
	})
	t.Run("full queue producer can be interrupted", func(t *testing.T) {
		q := splithttp.NewUploadQueue(1)
		if err := q.Push(splithttp.Packet{Seq: 0, Payload: []byte("first")}); err != nil {
			t.Fatal(err)
		}
		pushed := make(chan error, 1)
		go func() { pushed <- q.Push(splithttp.Packet{Seq: 1, Payload: []byte("second")}) }()
		closed := make(chan struct{})
		go func() { _ = q.Close(); close(closed) }()
		select {
		case <-closed:
		case <-time.After(time.Second):
			t.Fatal("close stuck behind full queue")
		}
		select {
		case err := <-pushed:
			if err == nil {
				t.Fatal("push succeeded after closure")
			}
		case <-time.After(time.Second):
			t.Fatal("producer stuck")
		}
		if _, err := q.Read(make([]byte, 1)); err != io.EOF {
			t.Fatal("read after closure", err)
		}
	})
	t.Run("stream reader is interrupted", func(t *testing.T) {
		q := splithttp.NewUploadQueue(1)
		reader, writer := io.Pipe()
		defer writer.Close()
		if err := q.Push(splithttp.Packet{Reader: reader}); err != nil {
			t.Fatal(err)
		}
		finished := make(chan error, 1)
		go func() { _, err := q.Read(make([]byte, 1)); finished <- err }()
		if err := q.Close(); err != nil {
			t.Fatal(err)
		}
		select {
		case err := <-finished:
			if err == nil {
				t.Fatal("read after cancellation")
			}
		case <-time.After(time.Second):
			t.Fatal("stream read stuck")
		}
	})
}
