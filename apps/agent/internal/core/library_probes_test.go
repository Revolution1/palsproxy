package core

import (
	"context"
	"crypto/x509"
	"encoding/pem"
	"github.com/google/uuid"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"testing"
	"time"
)

func TestLibraryDiagnosticIdentityLifecycle(t *testing.T) {
	for _, protocol := range []string{"anytls", "hysteria", "hysteria2", "tuic", "mieru-tcp", "mieru-udp", "naive"} {
		t.Run(protocol, func(t *testing.T) {
			fixture := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
			fixture.Close()
			certificate := fixture.TLS.Certificates[0]
			cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Certificate[0]})
			private, err := x509.MarshalPKCS8PrivateKey(certificate.PrivateKey)
			if err != nil {
				t.Fatal(err)
			}
			roots := x509.NewCertPool()
			roots.AppendCertsFromPEM(cert)
			echo, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer echo.Close()
			go func() {
				for {
					conn, err := echo.Accept()
					if err != nil {
						return
					}
					go func() { defer conn.Close(); io.Copy(conn, conn) }()
				}
			}()
			reserve, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reserve.Addr().(*net.TCPAddr).Port)
			reserve.Close()
			member := Member{ID: "alice", Password: strings.Repeat("b", 64)}
			account := ProxyAccount{ID: member.ID, Username: "member_private_identity", Password: member.Password}
			transport := TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "example.com", Certificate: cert, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots, Members: []Member{member}}
			settings := nodeconfig.Settings{Protocol: protocol, Server: "node.example.test", ServerPort: port, ServerName: "example.com", SendBPS: 12500000, ReceiveBPS: 12500000, CongestionControl: "cubic"}
			var start func() (*Instance, error)
			switch protocol {
			case "anytls":
				start = func() (*Instance, error) { return StartAnyTLS(AnyTLS{Transport: transport}) }
			case "hysteria":
				start = func() (*Instance, error) {
					return StartHysteria(Hysteria{Transport: transport, SendBPS: settings.SendBPS, ReceiveBPS: settings.ReceiveBPS})
				}
			case "hysteria2":
				start = func() (*Instance, error) { return StartHysteria2(Hysteria2{Transport: transport}) }
			case "tuic":
				start = func() (*Instance, error) {
					value := transport
					value.Members = nil
					return StartTUIC(TUIC{Transport: value, CongestionControl: "cubic", Accounts: []TUICMember{{ID: member.ID, Password: member.Password, UUID: probeidentity.UUID(member.Password)}}})
				}
			case "mieru-tcp", "mieru-udp":
				settings.Protocol = "mieru"
				settings.Transport = strings.TrimPrefix(protocol, "mieru-")
				settings.ServerName = ""
				start = func() (*Instance, error) {
					return StartMieru(Mieru{Listen: transport.Listen, Port: port, Transport: settings.Transport, Accounts: []ProxyAccount{account}})
				}
			case "naive":
				start = func() (*Instance, error) {
					value := transport
					value.Members = nil
					return StartNaive(Naive{Transport: value, Accounts: []ProxyAccount{account}})
				}
			}
			runtime := &Runtime{}
			if err = runtime.apply(1, []Member{member}, nil, start); err != nil {
				t.Fatal(err)
			}
			defer runtime.Close()
			registry := runtime.instance.probeRegistry()
			if registry == nil {
				t.Fatal("missing diagnostic registry")
			}
			registry.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
				if address == "93.184.216.34:443" {
					address = echo.Addr().String()
				}
				return (&net.Dialer{}).DialContext(ctx, network, address)
			}
			client := func(name, password string) ProtocolDiagnosticClient {
				t.Helper()
				value, err := NewProtocolDiagnosticClient(DiagnosticConnection{Settings: settings}, "127.0.0.1", port, DiagnosticCredentials{Username: name, Password: password}, cert)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { value.Close() })
				return value
			}
			connect := func(value ProtocolDiagnosticClient, target string) (net.Conn, error) {
				ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
				t.Cleanup(cancel)
				return value.DialContext(ctx, "tcp", target)
			}
			exchange := func(conn net.Conn) {
				t.Helper()
				conn.SetDeadline(time.Now().Add(3 * time.Second))
				if _, err := conn.Write([]byte("alive")); err != nil {
					t.Fatal(err)
				}
				data := make([]byte, 5)
				if _, err := io.ReadFull(conn, data); err != nil || string(data) != "alive" {
					t.Fatal("payload exchange", err)
				}
			}
			ordinary, err := connect(client(account.Username, member.Password), echo.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			defer ordinary.Close()
			exchange(ordinary)
			before, err := runtime.Usage()
			if err != nil {
				t.Fatal(err)
			}
			profile := probeidentity.Profile{ID: uuid.NewString(), Username: "probe_" + strings.Repeat("c", 32), Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
			if err = runtime.InstallProbe(1, profile); err != nil {
				t.Fatal(err)
			}
			if err = runtime.InstallProbe(1, profile); err != nil {
				t.Fatal("replay", err)
			}
			diagnostic := client(profile.Username, profile.Password)
			wrong, err := connect(diagnostic, "93.184.216.34:444")
			if err == nil {
				wrong.SetDeadline(time.Now().Add(time.Second))
				wrong.Write([]byte("deny"))
				if _, err = wrong.Read(make([]byte, 1)); err == nil {
					t.Fatal("wrong target admitted")
				}
				wrong.Close()
			}
			checked, err := connect(diagnostic, profile.Destination)
			if err != nil {
				t.Fatal(err)
			}
			defer checked.Close()
			exchange(checked)
			if err = runtime.RevokeProbe(profile.ID); err != nil {
				t.Fatal(err)
			}
			checked.SetDeadline(time.Now().Add(time.Second))
			if _, err = checked.Read(make([]byte, 1)); err == nil {
				t.Fatal("revoked stream remains open")
			}
			exchange(ordinary)
			after, err := runtime.Usage()
			if err != nil || before.Epoch != after.Epoch || after.Revision != before.Revision || len(after.Members) != 1 || after.Members[0].UploadBytes != 10 || after.Members[0].DownloadBytes != 10 {
				t.Fatal("ordinary accounting changed", err, after)
			}
			var sample ProbeSample
			for deadline := time.Now().Add(time.Second); ; {
				sample, err = runtime.ProbeUsage()
				if err != nil {
					t.Fatal(err)
				}
				if len(sample.Probes) == 1 && sample.Probes[0].Upload == 5 && sample.Probes[0].Download == 5 {
					if err = runtime.AcknowledgeProbe(1, sample.Probes[0]); err == nil {
						break
					}
				}
				if time.Now().After(deadline) {
					t.Fatal("final receipt", sample, err)
				}
				time.Sleep(time.Millisecond)
			}
			if runtime.InstallProbe(1, profile) == nil {
				t.Fatal("retired identity reinstalled")
			}
			replay, err := connect(diagnostic, profile.Destination)
			if err == nil {
				replay.SetDeadline(time.Now().Add(time.Second))
				replay.Write([]byte("deny"))
				if _, err = replay.Read(make([]byte, 1)); err == nil {
					t.Fatal("retired credential accepted")
				}
				replay.Close()
			}
			exchange(ordinary)
		})
	}
}
