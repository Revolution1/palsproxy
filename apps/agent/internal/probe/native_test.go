package probe

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/http/httptrace"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"sync"
	"testing"
	"time"
)

type mappedProtocolClient struct {
	protocolClient
	target string
	trace  *probeTransportTrace
}

func (c *mappedProtocolClient) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	if address != "93.184.216.34:443" {
		return nil, errors.New("test destination mismatch")
	}
	conn, err := c.protocolClient.DialContext(ctx, network, c.target)
	c.trace.record("dial", err)
	if err != nil {
		return nil, err
	}
	return &observedProbeConn{Conn: conn, trace: c.trace}, nil
}

// Test-only trace records errors, never request bytes or credentials.
type probeTransportTrace struct {
	mu     sync.Mutex
	errors []string
}

func (d *probeTransportTrace) record(stage string, err error) {
	if err == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.errors) < 8 {
		d.errors = append(d.errors, stage+": "+err.Error())
	}
}
func (d *probeTransportTrace) snapshot() []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return append([]string(nil), d.errors...)
}

type observedProbeConn struct {
	net.Conn
	trace *probeTransportTrace
}

func (c *observedProbeConn) Read(p []byte) (int, error) {
	n, err := c.Conn.Read(p)
	c.trace.record("read", err)
	return n, err
}
func (c *observedProbeConn) Write(p []byte) (int, error) {
	n, err := c.Conn.Write(p)
	c.trace.record("write", err)
	return n, err
}

func TestNativeProbeProtocolsAndTransports(t *testing.T) {
	for _, protocol := range []string{"vmess", "vless", "trojan", "shadowsocks"} {
		for _, network := range []string{"tcp", "ws", "grpc", "httpupgrade", "h2", "xhttp"} {
			if protocol == "shadowsocks" && network != "tcp" {
				continue
			}
			t.Run(protocol+"/"+network, func(t *testing.T) {
				trace := &probeTransportTrace{}
				target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.Host != "example.com" {
						t.Error("target Host changed")
					}
					w.WriteHeader(204)
				}))
				defer target.Close()
				cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: target.TLS.Certificates[0].Certificate[0]})
				private, err := x509.MarshalPKCS8PrivateKey(target.TLS.Certificates[0].PrivateKey)
				if err != nil {
					t.Fatal(err)
				}
				roots := x509.NewCertPool()
				roots.AddCert(target.Certificate())
				reservation, err := net.Listen("tcp", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				port := uint16(reservation.Addr().(*net.TCPAddr).Port)
				reservation.Close()
				node := testNode()
				node.Protocol = protocol
				node.Host = "proxy.example.test"
				node.Port = port
				node.Password = strings.Repeat("a", 64)
				node.ServerName = "example.com"
				node.TLS = protocol != "shadowsocks"
				credential := node.Password
				if protocol == "vmess" || protocol == "vless" {
					credential = probeidentity.UUID(credential)
				}
				input := core.TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "example.com", Certificate: cert, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots, Network: network, WebSocketPath: "", Members: []core.Member{{ID: "native-probe-test", Password: credential}}}
				settings := nodeconfig.Settings{Protocol: protocol, Server: node.Host, ServerPort: port, ServerName: node.ServerName, Security: "tls", Network: network, Cipher: "aes-128-gcm"}
				switch network {
				case "ws":
					input.WebSocketPath = "/friends"
					input.WebSocketHost = "example.com"
					settings.WebSocketPath = input.WebSocketPath
					settings.WebSocketHost = input.WebSocketHost
				case "grpc":
					input.GRPCServiceName = "/friends/Probe|ProbeMulti"
					settings.GRPCServiceName = input.GRPCServiceName
				case "httpupgrade":
					input.HTTPUpgradePath = "/friends"
					settings.HTTPUpgradePath = input.HTTPUpgradePath
				case "h2":
					input.H2Path = "/friends"
					input.H2Host = "example.com"
					settings.H2Path = input.H2Path
					settings.H2Host = input.H2Host
				case "xhttp":
					input.XHTTPPath = "/friends"
					input.XHTTPHost = "example.com"
					input.XHTTPMode = "packet-up"
					settings.XHTTPPath = input.XHTTPPath
					settings.XHTTPHost = input.XHTTPHost
					settings.XHTTPMode = input.XHTTPMode
				}
				var server *core.Instance
				switch protocol {
				case "vmess":
					server, err = core.StartVMess(input)
				case "vless":
					server, err = core.StartVLESS(core.VLESS{TLSNode: input})
				case "trojan":
					server, err = core.StartTrojan(input)
				case "shadowsocks":
					settings.Network = "tcp"
					settings.Security = "none"
					settings.ServerName = ""
					node.ServerName = ""
					server, err = core.StartShadowsocks(core.Shadowsocks{Listen: "127.0.0.1", Port: port, Cipher: settings.Cipher, Members: input.Members})
				}
				if err != nil {
					t.Fatal(err)
				}
				defer server.Close()
				node.Connection = &core.DiagnosticConnection{Settings: settings}
				runner := New()
				runner.roots = &tls.Config{RootCAs: roots}
				runner.clientRootPEM = cert
				runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
					return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
				}
				runner.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
					return (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort("127.0.0.1", strings.Split(address, ":")[1]))
				}
				runner.nativeClient = func(connection core.DiagnosticConnection, _ string, port uint16, credentials core.DiagnosticCredentials, cert []byte) (protocolClient, error) {
					client, err := core.NewDiagnosticClient(connection, "127.0.0.1", port, credentials.Password, cert)
					if err != nil {
						return nil, err
					}
					return &mappedProtocolClient{protocolClient: client, target: target.Listener.Addr().String(), trace: trace}, nil
				}
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer cancel()
				ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{TLSHandshakeDone: func(_ tls.ConnectionState, err error) { trace.record("target TLS", err) }})
				result := runner.Run(ctx, node, "https://example.com/")
				if result.Listener != "passed" || result.Handshake != "passed" || result.Egress != "passed" || result.Code != "" {
					t.Fatal("native protocol/transport probe failed", result, "transport errors", trace.snapshot())
				}
			})
		}
	}
}
