// Package probe verifies a fixed HTTPS destination through an authenticated proxy.
// The registry is operator-owned. Requests select a node, never an arbitrary URL.
package probe

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/probeidentity"
	"palsproxy/agent/internal/publicnet"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

type Node struct {
	Connection *core.DiagnosticConnection `json:"connection,omitempty"`
	TargetIP   string                     `json:"target_ip,omitempty"`
	ID         string                     `json:"id"`
	Revision   uint64                     `json:"revision"`
	Protocol   string                     `json:"protocol"`
	Host       string                     `json:"host"`
	Port       uint16                     `json:"port"`
	TLS        bool                       `json:"tls"`
	ServerName string                     `json:"server_name"`
	Username   string                     `json:"username"`
	Password   string                     `json:"password"`
	ExpiresAt  time.Time                  `json:"expires_at"`
}
type Result struct {
	Point     string    `json:"point,omitempty"`
	Target    string    `json:"target,omitempty"`
	NodeID    string    `json:"node_id"`
	Revision  uint64    `json:"revision"`
	SampledAt time.Time `json:"sampled_at"`
	Listener  string    `json:"listener"`
	Handshake string    `json:"handshake"`
	Egress    string    `json:"egress"`
	Code      string    `json:"code,omitempty"`
	LatencyMS *int64    `json:"latency_ms,omitempty"`
}
type Runner struct {
	clientRootPEM []byte
	nativeClient  func(core.DiagnosticConnection, string, uint16, core.DiagnosticCredentials, []byte) (protocolClient, error)
	point         string
	resolve       func(context.Context, string) ([]net.IPAddr, error)
	dial          func(context.Context, string, string) (net.Conn, error)
	roots         *tls.Config
}
type protocolClient interface {
	DialContext(context.Context, string, string) (net.Conn, error)
	Close() error
}

func New() *Runner {
	return &Runner{resolve: net.DefaultResolver.LookupIPAddr, dial: (&net.Dialer{Timeout: 3 * time.Second}).DialContext}
}
func Validate(node Node, target string, now time.Time) error {
	if node.TargetIP != "" && !publicnet.IsPublic(net.ParseIP(node.TargetIP)) {
		return errors.New("probe_target_blocked")
	}
	_, err := uuid.Parse(node.ID)
	u, e := url.Parse(target)
	if err != nil || node.Revision == 0 || node.Port == 0 || !validConnection(node) || len(node.Username) < 16 || len(node.Username) > 256 || len(node.Password) < 16 || len(node.Password) > 256 || !node.ExpiresAt.After(now) || node.ExpiresAt.After(now.Add(15*time.Minute)) {
		return errors.New("probe_configuration_invalid")
	}
	if e != nil || len(target) > 2048 || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" || (u.Port() != "" && u.Port() != "443") || strings.ContainsAny(target, "\r\n\t\\") || !validHost(node.Host) || !validHost(u.Hostname()) || (node.TLS && !validHost(node.ServerName)) {
		return errors.New("probe_target_blocked")
	}
	return nil
}
func validConnection(node Node) bool {
	if node.Protocol == "http" || node.Protocol == "socks5" {
		return node.Connection == nil
	}
	if node.Protocol != "vmess" && node.Protocol != "vless" && node.Protocol != "trojan" && node.Protocol != "shadowsocks" && node.Protocol != "anytls" && node.Protocol != "hysteria" && node.Protocol != "hysteria2" && node.Protocol != "tuic" && node.Protocol != "mieru" && node.Protocol != "naive" {
		return false
	}
	if node.Connection == nil || probeidentity.UUID(node.Password) == "" {
		return false
	}
	s := node.Connection.Settings
	return s.Protocol == node.Protocol && strings.EqualFold(s.Server, node.Host) && s.ServerPort == node.Port && strings.EqualFold(s.ServerName, node.ServerName) && node.TLS == (s.Protocol != "shadowsocks" && s.Protocol != "mieru" && s.Security != "none") && (s.Protocol != "shadowsocks" || (s.Cipher == "aes-128-gcm" || s.Cipher == "aes-256-gcm" || s.Cipher == "chacha20-ietf-poly1305"))
}
func validHost(host string) bool {
	if len(host) == 0 || len(host) > 253 || strings.ContainsAny(host, "\r\n\t /\\%") || strings.HasSuffix(host, ".") {
		return false
	}
	if ip := net.ParseIP(host); ip != nil {
		return publicnet.IsPublic(ip)
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
			return false
		}
		for _, r := range strings.ToLower(label) {
			if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
				return false
			}
		}
	}
	return strings.Contains(host, ".")
}
func (r *Runner) pin(ctx context.Context, host string, expected string) (string, error) {
	addresses, err := r.resolve(ctx, host)
	if err != nil || len(addresses) == 0 || len(addresses) > 16 {
		return "", errors.New("probe_dns_failed")
	}
	for _, address := range addresses {
		if address.Zone != "" || !publicnet.IsPublic(address.IP) {
			return "", errors.New("probe_target_blocked")
		}
	}
	if expected != "" {
		for _, address := range addresses {
			if address.IP.Equal(net.ParseIP(expected)) {
				return net.ParseIP(expected).String(), nil
			}
		}
		return "", errors.New("probe_target_blocked")
	}
	return addresses[0].IP.String(), nil
}
func (r *Runner) Run(ctx context.Context, node Node, target string) Result {
	result := Result{Point: r.point, NodeID: node.ID, Revision: node.Revision, SampledAt: time.Now().UTC(), Listener: "unverified", Handshake: "unverified", Egress: "unverified"}
	if r.point != "" {
		result.Target = target
	}
	if err := Validate(node, target, result.SampledAt); err != nil {
		result.Code = err.Error()
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	proxyIP, err := r.pin(ctx, node.Host, "")
	if err != nil {
		result.Code = err.Error()
		return result
	}
	destination, _ := url.Parse(target)
	targetIP, err := r.pin(ctx, destination.Hostname(), node.TargetIP)
	if err != nil {
		result.Code = err.Error()
		return result
	}
	serverName := destination.Hostname()
	originalHost := destination.Host
	destination.Host = net.JoinHostPort(targetIP, "443")
	proxyAddress := net.JoinHostPort(proxyIP, strconv.Itoa(int(node.Port)))
	proxyURL := &url.URL{Scheme: node.Protocol, Host: proxyAddress, User: url.UserPassword(node.Username, node.Password)}
	var connected, authenticated atomic.Bool
	targetTLS := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: serverName}
	if r.roots != nil {
		targetTLS.RootCAs = r.roots.RootCAs
	}
	transport := &http.Transport{Proxy: http.ProxyURL(proxyURL), TLSClientConfig: targetTLS, DisableKeepAlives: true, DisableCompression: true, ForceAttemptHTTP2: false, MaxResponseHeaderBytes: 8192, ResponseHeaderTimeout: 4 * time.Second, TLSHandshakeTimeout: 3 * time.Second}
	transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		if network != "tcp" || address != proxyAddress {
			return nil, errors.New("probe_target_blocked")
		}
		conn, err := r.dial(ctx, network, proxyAddress)
		if err != nil {
			return nil, err
		}
		connected.Store(true)
		if node.TLS {
			config := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: node.ServerName}
			if r.roots != nil {
				config.RootCAs = r.roots.RootCAs
			}
			secure := tls.Client(conn, config)
			if err = secure.HandshakeContext(ctx); err != nil {
				conn.Close()
				return nil, err
			}
			return secure, nil
		}
		return conn, nil
	}
	if node.Connection != nil {
		connection, err := r.pinnedConnection(ctx, node)
		if err != nil {
			result.Code = "probe_target_blocked"
			return result
		}
		// Separate reachability evidence from the lazy protocol client dial.
		udpEndpoint := node.Protocol == "hysteria" || node.Protocol == "hysteria2" || node.Protocol == "tuic" || (node.Protocol == "mieru" && connection.Settings.Transport == "udp")
		if !udpEndpoint {
			reachable, err := r.dial(ctx, "tcp", proxyAddress)
			if err != nil {
				result.Listener = "failed"
				result.Code = "probe_connection_failed"
				return result
			}
			reachable.Close()
			connected.Store(true)
		}
		factory := r.nativeClient
		if factory == nil {
			factory = func(c core.DiagnosticConnection, host string, port uint16, credentials core.DiagnosticCredentials, roots []byte) (protocolClient, error) {
				return core.NewProtocolDiagnosticClient(c, host, port, credentials, roots)
			}
		}
		credential := node.Password
		if node.Protocol == "vmess" || node.Protocol == "vless" {
			credential = probeidentity.UUID(credential)
		}
		native, err := factory(connection, proxyIP, node.Port, core.DiagnosticCredentials{Username: node.Username, Password: credential}, r.clientRootPEM)
		if err != nil {
			result.Listener = "passed"
			result.Handshake = "failed"
			result.Code = "probe_configuration_invalid"
			return result
		}
		defer native.Close()
		transport.Proxy = nil
		transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
			if network != "tcp" || address != destination.Host {
				return nil, errors.New("probe_target_blocked")
			}
			conn, err := native.DialContext(ctx, network, address)
			if err != nil {
				return nil, err
			}
			if udpEndpoint {
				connected.Store(true)
			}
			return &nativeProbeConn{Conn: conn, authenticated: &authenticated}, nil
		}
	}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	request, _ := http.NewRequestWithContext(ctx, http.MethodGet, destination.String(), nil)
	request.Host = originalHost
	request.Header.Set("User-Agent", "PalsProxy-Probe/0.1")
	request.Header.Set("Accept-Encoding", "identity")
	// Target TLS starts only after CONNECT or SOCKS authentication and tunnelling.
	request = request.WithContext(httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{TLSHandshakeStart: func() {
		if node.Connection == nil {
			authenticated.Store(true)
		}
	}}))
	started := time.Now()
	response, err := client.Do(request)
	if connected.Load() {
		result.Listener = "passed"
	} else {
		result.Listener = "failed"
	}
	if authenticated.Load() {
		result.Handshake = "passed"
	} else if connected.Load() {
		result.Handshake = "failed"
	}
	if err != nil {
		result.Code = "probe_connection_failed"
		if ctx.Err() != nil {
			result.Code = "probe_timeout"
		}
		if authenticated.Load() {
			result.Egress = "failed"
		}
		return result
	}
	defer response.Body.Close()
	size, readErr := io.Copy(io.Discard, io.LimitReader(response.Body, 8193))
	if readErr != nil || size > 8192 || response.StatusCode != http.StatusNoContent || response.Header.Get("Content-Encoding") != "" {
		result.Egress = "failed"
		result.Code = "probe_response_invalid"
		return result
	}
	elapsed := time.Since(started).Milliseconds()
	result.Egress = "passed"
	result.LatencyMS = &elapsed
	return result
}

type nativeProbeConn struct {
	net.Conn
	authenticated *atomic.Bool
}

func (c *nativeProbeConn) Read(p []byte) (int, error) {
	n, err := c.Conn.Read(p)
	if n > 0 {
		c.authenticated.Store(true)
	}
	return n, err
}

func (r *Runner) pinnedConnection(ctx context.Context, node Node) (core.DiagnosticConnection, error) {
	connection, err := core.CloneDiagnosticConnection(node.Connection)
	if err != nil {
		return connection, err
	}
	s := &connection.Settings
	host := node.ServerName
	if host == "" {
		host = node.Host
	}
	if s.Network == "ws" && s.WebSocketHost == "" {
		s.WebSocketHost = host
	}
	if s.Network == "httpupgrade" && s.HTTPUpgradeHost == "" {
		s.HTTPUpgradeHost = host
	}
	if s.Network == "xhttp" && s.XHTTPHost == "" {
		s.XHTTPHost = host
	}
	if raw := s.XHTTPExtra["downloadSettings"]; len(raw) > 0 {
		var down map[string]any
		if json.Unmarshal(raw, &down) != nil {
			return connection, errors.New("invalid diagnostic download")
		}
		original, ok := down["address"].(string)
		if !ok {
			return connection, errors.New("invalid diagnostic download")
		}
		address, err := r.pin(ctx, original, "")
		if err != nil {
			return connection, err
		}
		down["address"] = address
		tlsSettings, _ := down["tlsSettings"].(map[string]any)
		if tlsSettings == nil {
			tlsSettings = map[string]any{}
		}
		if down["security"] == "tls" {
			if tlsSettings["serverName"] == nil {
				tlsSettings["serverName"] = original
			}
			down["tlsSettings"] = tlsSettings
		}
		settings, _ := down["xhttpSettings"].(map[string]any)
		if settings == nil {
			settings = map[string]any{}
		}
		if settings["host"] == nil || settings["host"] == "" {
			requestHost := original
			if name, ok := tlsSettings["serverName"].(string); ok && name != "" {
				requestHost = name
			}
			settings["host"] = requestHost
		}
		down["xhttpSettings"] = settings
		s.XHTTPExtra["downloadSettings"], err = json.Marshal(down)
		if err != nil {
			return connection, err
		}
	}
	return connection, nil
}
