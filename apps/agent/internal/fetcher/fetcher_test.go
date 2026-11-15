package fetcher

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func fixture(t *testing.T, h http.HandlerFunc) (*Fetcher, string) {
	t.Helper()
	server := httptest.NewTLSServer(h)
	t.Cleanup(server.Close)
	u, _ := url.Parse(server.URL)
	roots := x509.NewCertPool()
	roots.AddCert(server.Certificate())
	f := New()
	f.tlsConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}
	f.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		host, _, _ := net.SplitHostPort(address)
		if host != "93.184.216.34" {
			t.Errorf("did not pin public IP: %s", address)
		}
		return (&net.Dialer{}).DialContext(ctx, network, u.Host)
	}
	return f, "https://example.com:" + u.Port()
}
func TestPublicTargets(t *testing.T) {
	for _, raw := range []string{"http://example.com/a", "https://127.0.0.1/a", "https://[::1]/a", "https://user:secret@example.com/a", "https://example.com/#token", "https://localhost/a", "https://example.com./", "https://example.com:0/", "https://foo\\bar.invalid/"} {
		if _, err := target(raw); err == nil {
			t.Errorf("accepted invalid target %s", raw)
		}
	}
	for _, ip := range []string{"127.0.0.1", "10.1.1.1", "100.64.0.1", "169.254.169.254", "192.0.2.1", "198.18.0.1", "224.0.0.1", "240.0.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002:7f00:1::1", "64:ff9b::7f00:1", "3fff::1"} {
		if public(net.ParseIP(ip)) {
			t.Errorf("accepted nonpublic IP %s", ip)
		}
	}
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"} {
		if !public(net.ParseIP(ip)) {
			t.Errorf("rejected public IP %s", ip)
		}
	}
}
func TestPinnedDNSAndRedirects(t *testing.T) {
	requests := 0
	f, base := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("forwarded credential")
		}
		if !strings.HasPrefix(r.Host, "example.com:") {
			t.Error("lost original Host")
		}
		if r.URL.Path == "/start" {
			w.Header().Set("Location", "/nodes")
			w.WriteHeader(302)
			return
		}
		w.Write([]byte("proxies: []"))
	})
	lookups := 0
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		lookups++
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}
	value, err := f.Fetch(context.Background(), base+"/start?token=synthetic")
	if err != nil || value.Text != "proxies: []" || lookups != 2 || requests != 2 {
		t.Fatalf("pinned redirect failed: %v lookups=%d requests=%d", err, lookups, requests)
	}
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}, {IP: net.ParseIP("127.0.0.1")}}, nil
	}
	if _, err = f.Fetch(context.Background(), base); Code(err) != "source_url_blocked" {
		t.Fatalf("mixed private answer accepted: %v", err)
	}
	if requests != 2 {
		t.Fatal("dialed private answer")
	}
}
func TestBlockedRedirectAndRebinding(t *testing.T) {
	f, base := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", "https://internal.example.invalid/secret")
		w.WriteHeader(302)
	})
	calls := 0
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		calls++
		if calls == 1 {
			return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
		}
		return []net.IPAddr{{IP: net.ParseIP("169.254.169.254")}}, nil
	}
	if _, err := f.Fetch(context.Background(), base); Code(err) != "source_url_blocked" {
		t.Fatalf("redirect escaped validation: %v", err)
	}
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}
	loop, loopBase := fixture(t, func(w http.ResponseWriter, r *http.Request) { w.Header().Set("Location", "/again"); w.WriteHeader(302) })
	if _, err := loop.Fetch(context.Background(), loopBase); Code(err) != "source_redirect_limit" {
		t.Fatalf("unbounded redirects: %v", err)
	}
}
func TestBodyBoundsTLSAndTimeout(t *testing.T) {
	f, base := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/gzip":
			w.Header().Set("Content-Encoding", "gzip")
			gz := gzip.NewWriter(w)
			gz.Write(bytes.Repeat([]byte("x"), MaxBytes+1))
			gz.Close()
		case "/large":
			w.Write(bytes.Repeat([]byte("x"), MaxBytes+1))
		case "/wait":
			<-r.Context().Done()
		default:
			w.WriteHeader(403)
			w.Write([]byte("do not disclose upstream secret"))
		}
	})
	for _, path := range []string{"/gzip", "/large"} {
		if _, err := f.Fetch(context.Background(), base+path); Code(err) != "source_response_too_large" {
			t.Errorf("size limit failed %s: %v", path, err)
		}
	}
	if _, err := f.Fetch(context.Background(), base+"/error"); Code(err) != "source_http_error" {
		t.Errorf("http code: %v", err)
	}
	f.timeout = 100 * time.Millisecond
	if _, err := f.Fetch(context.Background(), base+"/wait"); Code(err) != "source_fetch_timeout" {
		t.Errorf("timeout failed %v", err)
	}
	f.timeout = deadline
	f.tlsConfig = nil
	if _, err := f.Fetch(context.Background(), base); Code(err) != "source_fetch_failed" {
		t.Error("untrusted certificate accepted")
	}
}

func TestHeaderDeadlineBeforeOverallContext(t *testing.T) {
	f, base := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	})
	f.timeout = time.Minute
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if _, err := f.Fetch(ctx, base); Code(err) != "source_fetch_timeout" {
		t.Fatalf("header timeout classified as %s", Code(err))
	}
	if ctx.Err() != nil {
		t.Fatal("overall context expired before independent header timeout")
	}
}

type deadlineReader struct{}

func (deadlineReader) Read([]byte) (int, error) { return 0, os.ErrDeadlineExceeded }

func TestIndependentDNSTimeoutAndBodyReadDeadline(t *testing.T) {
	f := New()
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) {
		return nil, &net.DNSError{Err: "fixture timeout", IsTimeout: true}
	}
	if _, err := f.Fetch(context.Background(), "https://public.example.invalid/"); Code(err) != "source_fetch_timeout" {
		t.Fatalf("DNS timeout classified as %s", Code(err))
	}
	if _, err := readBody(&http.Response{Body: io.NopCloser(deadlineReader{}), ContentLength: -1}); Code(err) != "source_fetch_timeout" {
		t.Fatalf("body deadline classified as %s", Code(err))
	}
}

type blocking struct {
	started chan struct{}
	release chan struct{}
}

func (b blocking) FetchWithHeaders(context.Context, string, Headers) (Content, error) {
	b.started <- struct{}{}
	<-b.release
	return Content{Text: "synthetic", MediaType: "text/plain"}, nil
}
func TestHandlerAuthBoundedConcurrencyAndSafeErrors(t *testing.T) {
	secret := strings.Repeat("s", 32)
	b := blocking{make(chan struct{}, 4), make(chan struct{})}
	handler := Handler(secret, b)
	request := func(token, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/v1/fetch", strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	if request("wrong", `{"url":"https://example.com"}`).Code != 401 {
		t.Error("missing auth accepted")
	}
	for _, body := range []string{`{"url":"https://example.com","headers":{"Authorization":"private"}}`, `{} {}`, strings.Repeat("x", 9000)} {
		if request(secret, body).Code != 400 {
			t.Error("invalid body accepted")
		}
	}
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			w := request(secret, `{"url":"https://example.com"}`)
			if w.Code != 200 {
				t.Errorf("fetch code=%d", w.Code)
			}
			raw, _ := io.ReadAll(w.Result().Body)
			var data Content
			if json.Unmarshal(raw, &data) != nil || data.Text != "synthetic" {
				t.Error("bad content response")
			}
		})
	}
	for range 4 {
		<-b.started
	}
	if w := request(secret, `{"url":"https://example.com"}`); w.Code != 429 || w.Header().Get("Retry-After") != "5" {
		t.Error("concurrency not bounded")
	}
	close(b.release)
	wg.Wait()
}

func TestDNSDeadline(t *testing.T) {
	f := New()
	f.timeout = 20 * time.Millisecond
	f.resolve = func(ctx context.Context, _, _ string) ([]net.IPAddr, error) { <-ctx.Done(); return nil, ctx.Err() }
	if _, err := f.Fetch(context.Background(), "https://example.com/nodes"); Code(err) != "source_fetch_timeout" {
		t.Fatalf("DNS timeout classification: %v", err)
	}
}

func TestExplicitHeadersAndRedirectOrigins(t *testing.T) {
	var base string
	calls := 0
	f, initial := fixture(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		custom := r.URL.Path == "/same" || r.URL.Path == "/away"
		if custom {
			if r.Header.Get("Authorization") != "Bearer synthetic-upstream" || r.UserAgent() != "Synthetic-Client/1" || r.Header.Get("Accept") != "text/plain" {
				t.Error("lost explicit same-origin headers")
			}
		} else if r.Header.Get("Authorization") != "" || r.UserAgent() != "PalsProxy-SourceFetcher/0.1" {
			t.Error("leaked explicit headers across origins or restored them on return")
		}
		if r.Header.Get("Cookie") != "" || r.Header.Get("X-Forwarded-For") != "" {
			t.Error("forwarded browser headers")
		}
		switch r.URL.Path {
		case "/same":
			w.Header().Set("Location", "/away")
			w.WriteHeader(302)
		case "/away":
			u, _ := url.Parse(base)
			if u.Port() == "443" {
				u.Host = "example.com:444"
			} else {
				u.Host = "example.com:443"
			}
			u.Path = "/back"
			w.Header().Set("Location", u.String())
			w.WriteHeader(302)
		case "/back":
			w.Header().Set("Location", base+"/final")
			w.WriteHeader(302)
		default:
			w.Write([]byte("synthetic nodes"))
		}
	})
	base = initial
	h := Headers{"Authorization": "Bearer synthetic-upstream", "User-Agent": "Synthetic-Client/1", "Accept": "text/plain"}
	c, err := f.FetchWithHeaders(context.Background(), base+"/same", h)
	if err != nil || c.Text != "synthetic nodes" || calls != 4 {
		t.Fatalf("header redirect chain failed: %v calls=%d", err, calls)
	}
	if len(h) != 3 || h["Authorization"] != "Bearer synthetic-upstream" {
		t.Error("mutated caller settings")
	}
}

func TestHeaderValidationBeforeNetwork(t *testing.T) {
	f := New()
	calls := 0
	f.resolve = func(context.Context, string, string) ([]net.IPAddr, error) { calls++; return nil, nil }
	for _, h := range []Headers{{"Cookie": "secret"}, {"Host": "evil.invalid"}, {"X-Forwarded-For": "127.0.0.1"}, {"Accept-Encoding": "identity"}, {"authorization": "secret"}, {"Authorization": "secret\r\nInjected: x"}, {"User-Agent": ""}, {"Accept": "\t"}, {"Authorization": strings.Repeat("a", 2049)}, {"User-Agent": strings.Repeat("a", 257)}, {"Accept": strings.Repeat("a", 513)}, {"Accept": "non-ascii-中"}} {
		if _, err := f.FetchWithHeaders(context.Background(), "https://example.com/nodes", h); Code(err) != "source_headers_invalid" {
			t.Error("invalid headers were not rejected safely")
		}
	}
	if calls != 0 {
		t.Error("invalid headers reached resolver")
	}
	for _, h := range []Headers{nil, {}, {"Authorization": strings.Repeat("a", 2048), "User-Agent": strings.Repeat("a", 256), "Accept": strings.Repeat("a", 512)}} {
		if validateHeaders(h) != nil {
			t.Error("valid boundary headers rejected")
		}
	}
}

type headerClient struct {
	calls   int
	headers Headers
}

func (c *headerClient) FetchWithHeaders(_ context.Context, _ string, h Headers) (Content, error) {
	c.calls++
	c.headers = h
	return Content{Text: "synthetic"}, nil
}
func TestHandlerHeaderContractAndEnvelopeBound(t *testing.T) {
	secret := strings.Repeat("s", 32)
	c := &headerClient{}
	handler := Handler(secret, c)
	send := func(body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/v1/fetch", strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+secret)
		r.Header.Set("Cookie", "browser=synthetic")
		r.Header.Set("User-Agent", "Browser-agent")
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	for _, body := range []string{`{"url":"https://example.com","upstream_headers":{"Cookie":"synthetic-private"}}`, `{"url":"https://example.com","upstream_headers":{"Authorization":"synthetic\r\nInjected: x"}}`, `{"url":"https://example.com","upstream_headers":{"Accept":["text/plain"]}}`, `{"url":"https://example.com?x=` + strings.Repeat("a", 16384) + `"}`} {
		w := send(body)
		if w.Code != 400 || strings.Contains(w.Body.String(), "synthetic-private") {
			t.Error("unsafe envelope was accepted or echoed")
		}
	}
	if c.calls != 0 {
		t.Error("invalid envelope reached fetcher")
	}
	w := send(`{"url":"https://example.com","upstream_headers":{"Authorization":"Bearer upstream"}}`)
	if w.Code != 200 || c.calls != 1 || len(c.headers) != 1 || c.headers["Authorization"] != "Bearer upstream" {
		t.Error("explicit settings were not isolated from incoming service/browser headers")
	}
}
