package managed

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/usagequeue"
)

func TestCertificateBootstrapKeepsControlAliveWithoutOpeningListener(t *testing.T) {
	for _, denied := range []bool{false, true} {
		t.Run(map[bool]string{false: "waiting", true: "revoked"}[denied], func(t *testing.T) {
			intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			address := listener.Addr().String()
			port := uint16(listener.Addr().(*net.TCPAddr).Port)
			listener.Close()
			snapshot := nodeconfig.Snapshot{MachineID: intent.MachineID, Revision: 1, Nodes: []nodeconfig.Node{{ID: intent.NodeID, MachineID: intent.MachineID, Revision: 1, Settings: nodeconfig.Settings{Protocol: "trojan", Listen: "127.0.0.1", Port: port, Server: intent.ServerName, ServerPort: 443, ServerName: intent.ServerName, CertificateRef: "main"}, Members: []nodeconfig.Member{}}}}
			beats := make(chan control.Heartbeat, 2)
			prepared := make(chan struct{}, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
					w.WriteHeader(401)
					return
				}
				switch r.URL.Path {
				case "/api/v1/agent/exchange":
					json.NewEncoder(w).Encode(map[string]any{"accepted": true, "presence_status": "not_reported", "configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
				case "/api/v1/agent/control-snapshot":
					json.NewEncoder(w).Encode(map[string]any{"configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
				case "/api/v1/agent/certificate-tasks":
					json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": []certrequest.Intent{intent}})
				case "/api/v1/agent/certificate-requests":
					var csr certrequest.Public
					if json.NewDecoder(r.Body).Decode(&csr) != nil {
						t.Error("invalid CSR")
					}
					json.NewEncoder(w).Encode(map[string]any{"request_id": csr.RequestID, "state": "csr_ready", "csr_sha256": csr.SHA256})
				case "/api/v1/agent/issued-certificates":
					json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": []certrequest.Intent{}})
				case "/api/v1/agent/heartbeat":
					var beat control.Heartbeat
					json.NewDecoder(r.Body).Decode(&beat)
					beats <- beat
					if denied {
						w.WriteHeader(401)
						return
					}
					w.Write([]byte(`{"accepted":true}`))
				default:
					w.WriteHeader(404)
				}
			}))
			defer server.Close()
			panel, err := control.NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
			if err != nil {
				t.Fatal(err)
			}
			defer panel.Close()
			privateDir := func() string { dir := t.TempDir(); os.Chmod(dir, 0700); return dir }
			external, err := control.OpenCertificateStore(privateDir(), map[string]control.CertificateFiles{})
			if err != nil {
				t.Fatal(err)
			}
			defer external.Close()
			requests, err := certrequest.Open(privateDir(), server.URL, intent.MachineID)
			if err != nil {
				t.Fatal(err)
			}
			defer requests.Close()
			queue, err := usagequeue.Open(privateDir(), "bootstrap")
			if err != nil {
				t.Fatal(err)
			}
			defer queue.Close()
			roots := x509.NewCertPool()
			fleet := core.NewFleetWithIssuedCertificates(intent.MachineID, external, requests, roots)
			defer fleet.Close()
			reporter, err := control.NewReporter("test")
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			done := make(chan error, 1)
			go func() {
				done <- RunWithCertificateTrust(ctx, panel, reporter, fleet, intent.MachineID, queue, requests, func(s CertificatePreparation) {
					if s.Submitted > 0 {
						select {
						case prepared <- struct{}{}:
						default:
						}
					}
				}, roots)
			}()
			select {
			case beat := <-beats:
				if beat.CoreState != "failed" || beat.AppliedRevision != 0 {
					t.Fatal("unapplied configuration acknowledged")
				}
				if len(beat.Logs) != 1 || beat.Logs[0].Code != "certificate_load_failed" || beat.Logs[0].Revision != 1 {
					t.Fatal("missing failed certificate revision")
				}
			case <-time.After(5 * time.Second):
				t.Fatal("missing failed heartbeat")
			}
			if denied {
				select {
				case err := <-done:
					var rejected *control.RequestError
					if !errors.As(err, &rejected) || rejected.Status != 401 {
						t.Fatal("revocation ignored", err)
					}
				case <-time.After(5 * time.Second):
					t.Fatal("revocation did not stop agent")
				}
				return
			}
			select {
			case <-prepared:
			case err := <-done:
				t.Fatal("agent stopped before CSR preparation", err)
			case <-time.After(5 * time.Second):
				t.Fatal("CSR preparation stopped")
			}
			if conn, err := net.DialTimeout("tcp", address, 100*time.Millisecond); err == nil {
				conn.Close()
				t.Fatal("unverified listener opened")
			}
			select {
			case err := <-done:
				t.Fatal("agent exited while waiting", err)
			case <-time.After(100 * time.Millisecond):
			}
			cancel()
			select {
			case err := <-done:
				if !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
			case <-time.After(5 * time.Second):
				t.Fatal("agent did not stop")
			}
		})
	}
}
