package core

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestHTTPFleetLifecycle(t *testing.T) {
	for _, secure := range []bool{false, true} {
		t.Run(map[bool]string{false: "plain", true: "tls"}[secure], func(t *testing.T) {
			machine := "11111111-1111-4111-8111-111111111111"
			id := "22222222-2222-4222-8222-222222222222"
			alice := "33333333-3333-4333-8333-333333333333"
			bob := "44444444-4444-4444-8444-444444444444"
			target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, strings.Repeat("payload", 2048)) }))
			defer target.Close()
			reserve, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reserve.Addr().(*net.TCPAddr).Port)
			reserve.Close()
			var store *control.CertificateStore
			roots := x509.NewCertPool()
			if secure {
				fixture := httptest.NewTLSServer(http.NotFoundHandler())
				defer fixture.Close()
				certificate := fixture.Certificate()
				roots.AddCert(certificate)
				private, err := x509.MarshalPKCS8PrivateKey(fixture.TLS.Certificates[0].PrivateKey)
				if err != nil {
					t.Fatal(err)
				}
				dir := t.TempDir()
				if err := os.Chmod(dir, 0700); err != nil {
					t.Fatal(err)
				}
				for name, data := range map[string][]byte{"cert.pem": pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw}), "key.pem": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), "ca.pem": pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw})} {
					if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
						t.Fatal(err)
					}
				}
				store, err = control.OpenCertificateStore(dir, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "ca.pem"}})
				if err != nil {
					t.Fatal(err)
				}
				defer store.Close()
			}
			node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "http", TLSEnabled: &secure, Listen: "127.0.0.1", Port: port, Server: "127.0.0.1", ServerPort: port}, Members: []nodeconfig.Member{{ID: alice, Username: "opaque-account-a", Password: strings.Repeat("a", 64)}, {ID: bob, Username: "opaque-account-b", Password: strings.Repeat("b", 64)}}}
			if secure {
				node.Settings.ServerName = "127.0.0.1"
				node.Settings.CertificateRef = "main"
			}
			fleet := NewFleet(machine, store)
			defer func() { fleet.Close() }()
			apply := func(revision uint64) {
				t.Helper()
				node.Revision = revision
				if err := fleet.Apply(nodeconfig.Snapshot{MachineID: machine, Revision: revision, Nodes: []nodeconfig.Node{node}}); err != nil {
					t.Fatal(err)
				}
			}
			request := func(username, password string, trust *x509.CertPool, serverName string) (int, error) {
				scheme := "http"
				if secure {
					scheme = "https"
				}
				proxy := &url.URL{Scheme: scheme, Host: net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))), User: url.UserPassword(username, password)}
				transport := &http.Transport{Proxy: http.ProxyURL(proxy), TLSClientConfig: &tls.Config{RootCAs: trust, ServerName: serverName, MinVersion: tls.VersionTLS12}, DisableKeepAlives: true}
				defer transport.CloseIdleConnections()
				response, err := (&http.Client{Transport: transport, Timeout: 3 * time.Second}).Get(target.URL)
				if err != nil {
					return 0, err
				}
				defer response.Body.Close()
				_, err = io.Copy(io.Discard, response.Body)
				return response.StatusCode, err
			}
			check := func(username, password string, want int) {
				t.Helper()
				status, err := request(username, password, roots, "")
				if err != nil || status != want {
					t.Fatalf("HTTP status %d, expected %d, error %v", status, want, err)
				}
			}
			apply(1)
			check("opaque-account-a", strings.Repeat("a", 64), 200)
			check("opaque-account-b", strings.Repeat("b", 64), 200)
			if secure {
				if _, err := request("opaque-account-a", strings.Repeat("a", 64), x509.NewCertPool(), ""); err == nil {
					t.Fatal("untrusted certificate accepted")
				}
				if _, err := request("opaque-account-a", strings.Repeat("a", 64), roots, "wrong.invalid"); err == nil {
					t.Fatal("wrong server name accepted")
				}
			}
			samples, err := fleet.Samples()
			if err != nil {
				t.Fatal(err)
			}
			if len(samples[id].Members) != 2 {
				t.Fatal("missing member samples")
			}
			for _, member := range samples[id].Members {
				if member.MemberID != alice && member.MemberID != bob {
					t.Fatal("wrong member identity")
				}
				if member.DownloadBytes < 14336 {
					t.Fatal("missing member traffic")
				}
			}
			node.Members = node.Members[1:]
			apply(2)
			check("opaque-account-a", strings.Repeat("a", 64), 407)
			check("opaque-account-b", strings.Repeat("b", 64), 200)
			retained := node.Members
			node.Members = []nodeconfig.Member{}
			apply(3)
			if fleet.State().CoreState != "stopped" {
				t.Fatal("empty HTTP fleet not stopped")
			}
			if _, err := request("opaque-account-b", strings.Repeat("b", 64), roots, ""); err == nil {
				t.Fatal("empty accounts still listening")
			}
			node.Members = retained
			apply(4)
			check("opaque-account-b", strings.Repeat("b", 64), 200)
			fleet.Close()
			fleet = NewFleet(machine, store)
			apply(4)
			check("opaque-account-a", strings.Repeat("a", 64), 407)
			check("opaque-account-b", strings.Repeat("b", 64), 200)
		})
	}
}
