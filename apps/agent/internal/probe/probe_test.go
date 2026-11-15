package probe

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"github.com/google/uuid"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func testNode() Node {
	return Node{ID: uuid.NewString(), Revision: 1, Protocol: "http", Host: "proxy.example.test", Port: 443, Username: "probe-user-12345678", Password: "probe-secret-12345678", ExpiresAt: time.Now().Add(10 * time.Minute)}
}
func TestPolicyBeforeNetwork(t *testing.T) {
	for _, host := range []string{"127.0.0.1", "10.1.2.3", "::1", "169.254.169.254", "bad%zone", "localhost", "private.example."} {
		node := testNode()
		node.Host = host
		if Validate(node, "https://target.example.test/", time.Now()) == nil {
			t.Fatal(host)
		}
	}
	for _, target := range []string{"http://target.example.test/", "https://user:pass@target.example.test/", "https://target.example.test:8443/", "https://127.0.0.1/", "https://target.example.test/#x"} {
		if Validate(testNode(), target, time.Now()) == nil {
			t.Fatal(target)
		}
	}
	runner := New()
	var dials atomic.Int32
	runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}, {IP: net.ParseIP("10.0.0.1")}}, nil
	}
	runner.dial = func(context.Context, string, string) (net.Conn, error) { dials.Add(1); return nil, context.Canceled }
	result := runner.Run(context.Background(), testNode(), "https://target.example.test/")
	if result.Code != "probe_target_blocked" || dials.Load() != 0 {
		t.Fatal(result, dials.Load())
	}
}
func TestAuthenticatedHTTPProbe(t *testing.T) {
	for _, mode := range []string{"success", "wrong_auth", "redirect", "untrusted", "large"} {
		t.Run(mode, func(t *testing.T) {
			target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Host != "example.com" {
					t.Error("target Host changed", r.Host)
				}
				if mode == "redirect" {
					w.Header().Set("Location", "https://private.invalid/")
					w.WriteHeader(302)
					return
				}
				if mode == "large" {
					w.Write([]byte(strings.Repeat("x", 9000)))
					return
				}
				w.WriteHeader(204)
			}))
			defer target.Close()
			node := testNode()
			var connections atomic.Int32
			proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				connections.Add(1)
				if r.Method != "CONNECT" || r.Host != "93.184.216.34:443" {
					t.Error("unpinned CONNECT", r.Method, r.Host)
					w.WriteHeader(400)
					return
				}
				expected := "Basic " + base64.StdEncoding.EncodeToString([]byte(node.Username+":"+node.Password))
				if mode == "wrong_auth" || r.Header.Get("Proxy-Authorization") != expected {
					w.WriteHeader(407)
					return
				}
				upstream, err := net.Dial("tcp", target.Listener.Addr().String())
				if err != nil {
					t.Error(err)
					return
				}
				defer upstream.Close()
				conn, buffer, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Error(err)
					return
				}
				defer conn.Close()
				buffer.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
				buffer.Flush()
				go io.Copy(upstream, buffer)
				io.Copy(conn, upstream)
			}))
			defer proxy.Close()
			runner := New()
			runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
				return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
			}
			runner.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
				if address != "93.184.216.34:443" {
					t.Error(address)
				}
				return (&net.Dialer{}).DialContext(ctx, network, proxy.Listener.Addr().String())
			}
			roots := x509.NewCertPool()
			roots.AddCert(target.Certificate())
			if mode != "untrusted" {
				runner.roots = &tls.Config{RootCAs: roots}
			}
			// httptest's standard certificate is issued for example.com.
			result := runner.Run(context.Background(), node, "https://example.com/")
			if mode == "success" && (result.Egress != "passed" || result.Handshake != "passed" || result.LatencyMS == nil) {
				t.Fatal(result)
			}
			if mode != "success" && result.Egress == "passed" {
				t.Fatal("accepted failed probe", result)
			}
			if mode == "wrong_auth" && result.Handshake != "failed" {
				t.Fatal(result)
			}
			if mode != "success" && result.LatencyMS != nil {
				t.Fatal("failure returned successful latency")
			}
			if connections.Load() != 1 {
				t.Fatal("unexpected retry", connections.Load())
			}
		})
	}
}
func TestBudgetReplayAndRestart(t *testing.T) {
	directory := t.TempDir()
	if err := os.Chmod(directory, 0700); err != nil {
		t.Fatal(err)
	}
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	node := testNode()
	runner := New()
	var calls atomic.Int32
	runner.resolve = func(context.Context, string) ([]net.IPAddr, error) { calls.Add(1); return nil, context.Canceled }
	attempt := uuid.NewString()
	first, err := store.Execute(context.Background(), runner, attempt, node, "https://example.com/", 1)
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			result, e := store.Execute(context.Background(), runner, attempt, node, "https://example.com/", 1)
			if e != nil || result.Code != first.Code {
				t.Error(result, e)
			}
		}()
	}
	wg.Wait()
	store.Close()
	store, err = Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if _, err = store.Execute(context.Background(), runner, attempt, node, "https://example.com/", 1); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("replayed external work", calls.Load())
	}
	if _, err = store.Execute(context.Background(), runner, uuid.NewString(), node, "https://example.com/", 1); err == nil || err.Error() != "probe_budget_exceeded" {
		t.Fatal(err)
	}
	if _, err = store.Execute(context.Background(), runner, attempt, node, "https://other.example.com/", 1); err == nil || err.Error() != "probe_attempt_conflict" {
		t.Fatal(err)
	}
}

func TestAuthenticatedSOCKSProbe(t *testing.T) {
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	defer target.Close()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	node := testNode()
	node.Protocol = "socks5"
	done := make(chan error, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			done <- err
			return
		}
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(5 * time.Second))
		read := func(n int) []byte {
			data := make([]byte, n)
			if _, e := io.ReadFull(conn, data); e != nil {
				err = e
			}
			return data
		}
		greeting := read(2)
		read(int(greeting[1]))
		conn.Write([]byte{5, 2})
		auth := read(2)
		username := read(int(auth[1]))
		length := read(1)
		password := read(int(length[0]))
		if err != nil || string(username) != node.Username || string(password) != node.Password {
			done <- io.ErrUnexpectedEOF
			return
		}
		conn.Write([]byte{1, 0})
		request := read(10)
		if err != nil || request[0] != 5 || request[1] != 1 || request[3] != 1 || net.IP(request[4:8]).String() != "93.184.216.34" || request[8] != 1 || request[9] != 187 {
			done <- io.ErrUnexpectedEOF
			return
		}
		upstream, e := net.Dial("tcp", target.Listener.Addr().String())
		if e != nil {
			done <- e
			return
		}
		defer upstream.Close()
		conn.Write([]byte{5, 0, 0, 1, 127, 0, 0, 1, 0, 1})
		go io.Copy(upstream, conn)
		_, e = io.Copy(conn, upstream)
		done <- e
	}()
	runner := New()
	runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}
	runner.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		if address != "93.184.216.34:443" {
			t.Error(address)
		}
		return (&net.Dialer{}).DialContext(ctx, network, listener.Addr().String())
	}
	roots := x509.NewCertPool()
	roots.AddCert(target.Certificate())
	runner.roots = &tls.Config{RootCAs: roots}
	result := runner.Run(context.Background(), node, "https://example.com/")
	if result.Listener != "passed" || result.Handshake != "passed" || result.Egress != "passed" || result.LatencyMS == nil {
		t.Fatal(result)
	}
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("tunnel did not close")
	}
}
