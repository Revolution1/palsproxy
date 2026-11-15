// Package fetcher retrieves subscription content from public HTTPS origins.
// It never uses environment HTTP proxies, browser headers, or a second DNS lookup.
package fetcher

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"palsproxy/agent/internal/publicnet"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const MaxBytes = 1 << 20
const deadline = 12 * time.Second

type Error struct{ Code string }

func (e *Error) Error() string  { return e.Code }
func failure(code string) error { return &Error{code} }

type Content struct {
	Text      string `json:"text"`
	MediaType string `json:"media_type"`
}
type Fetcher struct {
	resolve   func(context.Context, string, string) ([]net.IPAddr, error)
	dial      func(context.Context, string, string) (net.Conn, error)
	tlsConfig *tls.Config
	timeout   time.Duration
}

func New() *Fetcher {
	return &Fetcher{resolve: func(ctx context.Context, _ string, host string) ([]net.IPAddr, error) {
		return net.DefaultResolver.LookupIPAddr(ctx, host)
	}, dial: (&net.Dialer{Timeout: 5 * time.Second}).DialContext, timeout: deadline}
}

func public(ip net.IP) bool { return publicnet.IsPublic(ip) }
func target(raw string) (*url.URL, error) {
	if len(raw) > 4096 || strings.ContainsAny(raw, "\r\n\t\\") {
		return nil, failure("source_url_blocked")
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" || u.Opaque != "" || u.Hostname() == "" {
		return nil, failure("source_url_blocked")
	}
	host := strings.ToLower(u.Hostname())
	if strings.HasSuffix(host, ".") || strings.Contains(host, "%") || strings.Contains(host, ":") || net.ParseIP(host) != nil || !strings.Contains(host, ".") {
		return nil, failure("source_url_blocked")
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
			return nil, failure("source_url_blocked")
		}
		for _, c := range label {
			if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
				return nil, failure("source_url_blocked")
			}
		}
	}
	if len(host) > 253 {
		return nil, failure("source_url_blocked")
	}
	if p := u.Port(); p != "" {
		n, e := strconv.Atoi(p)
		if e != nil || n < 1 || n > 65535 {
			return nil, failure("source_url_blocked")
		}
	}
	return u, nil
}
func (f *Fetcher) Fetch(ctx context.Context, raw string) (Content, error) {
	return f.FetchWithHeaders(ctx, raw, nil)
}
func (f *Fetcher) FetchWithHeaders(ctx context.Context, raw string, supplied Headers) (Content, error) {
	if err := validateHeaders(supplied); err != nil {
		return Content{}, err
	}
	// Own a snapshot; a redirect drops it permanently, including a later return
	// to the initial origin. Each request still revalidates DNS and pinned TLS.
	headers := make(Headers, len(supplied))
	for k, v := range supplied {
		headers[k] = v
	}
	ctx, cancel := context.WithTimeout(ctx, f.timeout)
	defer cancel()
	for redirects := 0; redirects <= 3; redirects++ {
		u, err := target(raw)
		if err != nil {
			return Content{}, err
		}
		ips, err := f.resolve(ctx, "ip", u.Hostname())
		if err != nil || len(ips) == 0 {
			if ctx.Err() != nil {
				return Content{}, failure("source_fetch_timeout")
			}
			return Content{}, networkFailure(err)
		}
		for _, ip := range ips {
			if ip.Zone != "" || !public(ip.IP) {
				return Content{}, failure("source_url_blocked")
			}
		}
		port := u.Port()
		if port == "" {
			port = "443"
		}
		pinned := net.JoinHostPort(ips[0].IP.String(), port)
		config := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: u.Hostname()}
		if f.tlsConfig != nil {
			config = f.tlsConfig.Clone()
			config.ServerName = u.Hostname()
		}
		transport := &http.Transport{Proxy: nil, DisableKeepAlives: true, DisableCompression: true, ForceAttemptHTTP2: false, TLSClientConfig: config, TLSHandshakeTimeout: 5 * time.Second, ResponseHeaderTimeout: 8 * time.Second, MaxResponseHeaderBytes: 32768, DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, p, e := net.SplitHostPort(address)
			if e != nil || !strings.EqualFold(host, u.Hostname()) || p != port {
				return nil, failure("source_url_blocked")
			}
			return f.dial(ctx, network, pinned)
		}}
		client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
		if err != nil {
			return Content{}, failure("source_url_blocked")
		}
		req.Header.Set("User-Agent", "PalsProxy-SourceFetcher/0.1")
		req.Header.Set("Accept", "application/yaml, text/yaml, text/plain, application/json")
		req.Header.Set("Accept-Encoding", "gzip")
		for name, value := range headers {
			req.Header.Set(name, value)
		}
		resp, err := client.Do(req)
		if err != nil {
			transport.CloseIdleConnections()
			if ctx.Err() != nil {
				return Content{}, failure("source_fetch_timeout")
			}
			return Content{}, networkFailure(err)
		}
		if resp.StatusCode >= 300 && resp.StatusCode < 400 {
			loc, e := resp.Location()
			resp.Body.Close()
			transport.CloseIdleConnections()
			if e != nil || redirects == 3 {
				return Content{}, failure("source_redirect_limit")
			}
			raw = loc.String()
			if origin(loc) != origin(u) {
				headers = nil
			}
			continue
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			transport.CloseIdleConnections()
			return Content{}, failure("source_http_error")
		}
		content, readErr := readBody(resp)
		resp.Body.Close()
		transport.CloseIdleConnections()
		if ctx.Err() != nil {
			return Content{}, failure("source_fetch_timeout")
		}
		return content, readErr
	}
	return Content{}, failure("source_redirect_limit")
}
func readBody(resp *http.Response) (Content, error) {
	if resp.ContentLength > MaxBytes {
		return Content{}, failure("source_response_too_large")
	}
	wire, err := io.ReadAll(io.LimitReader(resp.Body, MaxBytes+1))
	if err != nil {
		return Content{}, networkFailure(err)
	}
	if len(wire) > MaxBytes {
		return Content{}, failure("source_response_too_large")
	}
	body := wire
	switch strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Encoding"))) {
	case "", "identity":
	case "gzip":
		gz, e := gzip.NewReader(bytes.NewReader(wire))
		if e != nil {
			return Content{}, failure("source_invalid_content")
		}
		body, err = io.ReadAll(io.LimitReader(gz, MaxBytes+1))
		gz.Close()
		if err != nil {
			return Content{}, failure("source_invalid_content")
		}
	default:
		return Content{}, failure("source_invalid_content")
	}
	if len(body) > MaxBytes {
		return Content{}, failure("source_response_too_large")
	}
	if len(body) == 0 || !utf8.Valid(body) {
		return Content{}, failure("source_invalid_content")
	}
	return Content{Text: string(body), MediaType: strings.Split(resp.Header.Get("Content-Type"), ";")[0]}, nil
}

// Transport/DNS deadlines can expire before the overall fetch context. Preserve
// their timeout classification rather than reporting a generic upstream failure.
func networkFailure(err error) error {
	var timeout net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &timeout) && timeout.Timeout()) {
		return failure("source_fetch_timeout")
	}
	return failure("source_fetch_failed")
}
func Code(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return "source_fetch_failed"
}
