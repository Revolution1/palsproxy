package managed

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/usagequeue"
)

func TestManagedSyncSurvivesTransientFailureAndStopsOnRevocation(t *testing.T) {
	certificateServer := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	leaf := certificateServer.Certificate()
	pair := certificateServer.TLS.Certificates[0]
	certificateServer.Close()
	private, err := x509.MarshalPKCS8PrivateKey(pair.PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leaf.Raw})
	for name, data := range map[string][]byte{"cert.pem": certPEM, "key.pem": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})} {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	store, err := control.OpenCertificateStore(dir, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "cert.pem"}})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(listener.Addr().(*net.TCPAddr).Port)
	defer listener.Close()
	machine := "11111111-1111-4111-8111-111111111111"
	snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "trojan", Listen: "127.0.0.1", Port: port, Server: "127.0.0.1", ServerPort: port, ServerName: leaf.DNSNames[0], CertificateRef: "main"}, Members: []nodeconfig.Member{}}}}
	var configStatus, heartbeatStatus, usageStatus atomic.Int32
	usageStatus.Store(200)
	deliveries := make(chan string, 32)
	configStatus.Store(200)
	heartbeatStatus.Store(200)
	heartbeats := make(chan control.Heartbeat, 16)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/api/v1/agent/control-snapshot":
			w.WriteHeader(int(configStatus.Load()))
			json.NewEncoder(w).Encode(map[string]any{"configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
		case "/api/v1/agent/usage":
			var batch struct {
				ID string `json:"batch_id"`
			}
			if err := json.NewDecoder(r.Body).Decode(&batch); err != nil {
				t.Error(err)
			}
			deliveries <- batch.ID
			w.WriteHeader(int(usageStatus.Load()))
			json.NewEncoder(w).Encode(map[string]any{"batch_id": batch.ID, "replayed": false})
		case "/api/v1/agent/presence":
			w.Write([]byte(`{"ok":true}`))
		case "/api/v1/agent/heartbeat":
			var beat control.Heartbeat
			if err := json.NewDecoder(r.Body).Decode(&beat); err != nil {
				t.Error(err)
			}
			heartbeats <- beat
			w.WriteHeader(503) // A failed last report must not mask a fatal bind error.
		case "/api/v1/agent/exchange", "/api/v1/agent/telemetry":
			var input struct {
				Heartbeat control.Heartbeat `json:"heartbeat"`
				Presence  json.RawMessage   `json:"presence"`
			}
			if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
				t.Error(err)
			}
			status := int(heartbeatStatus.Load())
			if r.URL.Path == "/api/v1/agent/exchange" && configStatus.Load() != 200 {
				status = int(configStatus.Load())
			}
			if input.Heartbeat.CoreState == "running" {
				heartbeats <- input.Heartbeat
			}
			if r.URL.Path == "/api/v1/agent/exchange" {
				w.Header().Set("PalsProxy-Agent-Version", "0.1.0-rc.2")
				if status == 206 {
					w.Header().Set("Content-Length", "7000")
					w.WriteHeader(200)
					w.Write([]byte(`{"accepted":true,`))
					return
				}
			}
			w.WriteHeader(status)
			presence := "not_reported"
			if len(input.Presence) > 0 {
				presence = "accepted"
			}
			if r.URL.Path == "/api/v1/agent/telemetry" {
				json.NewEncoder(w).Encode(map[string]any{"accepted": true})
			} else {
				json.NewEncoder(w).Encode(map[string]any{"accepted": true, "presence_status": presence, "configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
			}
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
	reporter, err := control.NewReporter("test")
	if err != nil {
		t.Fatal(err)
	}
	queue, err := usagequeue.Open(dir, "managed-fixture")
	if err != nil {
		t.Fatal(err)
	}
	defer queue.Close()
	fleet := core.NewFleet(machine, store)
	defer fleet.Close()
	t.Run("occupied port reports failure without acknowledging the revision", func(t *testing.T) {
		attempt, _ := control.NewReporter("test")
		if err := Sync(context.Background(), panel, attempt, fleet, machine, queue); !errors.Is(err, core.ErrListenerStart) {
			t.Fatal("listener startup failure not preserved")
		}
		select {
		case failed := <-heartbeats:
			if failed.CoreState != "failed" || failed.AppliedRevision != 0 || len(failed.Logs) != 1 ||
				failed.Logs[0].Code != "listener_start_failed" || failed.Logs[0].Revision != 1 {
				t.Fatal("incorrect failure report")
			}
		default:
			t.Fatal("missing failure report")
		}
	})
	listener.Close()
	var versions []string
	reporter.OnApplied = func(version string) { versions = append(versions, version) }
	if err := Sync(context.Background(), panel, reporter, fleet, machine, queue); err != nil {
		t.Fatal(err)
	}
	beat := <-heartbeats
	batch, err := queue.Peek()
	if err != nil || batch == nil || batch.NodeID != snapshot.Nodes[0].ID || batch.Usage.Epoch == "" || batch.Usage.Revision != 1 {
		t.Fatal("running node sample not persisted")
	}
	if beat.CoreState != "running" || beat.AppliedRevision != 1 {
		t.Fatal("reported unapplied configuration")
	}
	if len(beat.Logs) != 1 || beat.Logs[0].Code != "listeners_started" || beat.Logs[0].Revision != 1 {
		t.Fatal("missing listener log")
	}
	requestDir := t.TempDir()
	os.Chmod(requestDir, 0700)
	requestStore, err := certrequest.Open(requestDir, server.URL, machine)
	if err != nil {
		t.Fatal(err)
	}
	defer requestStore.Close()
	requestCtx, requestCancel := context.WithCancel(context.Background())
	requestDone := make(chan error, 1)
	failed := make(chan struct{}, 1)
	go func() {
		requestDone <- prepareCertificateLoop(requestCtx, panel, requestStore, machine, func(status CertificatePreparation) {
			if status.State == "poll_failed" {
				select {
				case failed <- struct{}{}:
				default:
				}
			}
		}, time.Second, time.Minute)
	}()
	defer func() { requestCancel(); <-requestDone }()
	select {
	case <-failed:
	case <-time.After(time.Second):
		t.Fatal("certificate failure was not reported")
	}
	roots := x509.NewCertPool()
	roots.AddCert(leaf)
	conn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: leaf.DNSNames[0], MinVersion: tls.VersionTLS12})
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
	stopped := func() {
		t.Helper()
		if fleet.State().CoreState != "stopped" {
			t.Fatal("core not stopped")
		}
		if c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second); err == nil {
			c.Close()
			t.Fatal("listener survived failure")
		}
	}
	for _, status := range []int32{429, 503, 206} {
		configStatus.Store(status)
		err = Sync(context.Background(), panel, reporter, fleet, machine, queue)
		var requestError *control.RequestError
		if !errors.As(err, &requestError) || !requestError.Retryable {
			t.Fatal("transient error not retryable")
		}
		if requestError.Interrupted != (status == 206) {
			t.Fatal("expected a retryable interrupted body only on the truncated response")
		}
		c, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: leaf.DNSNames[0], MinVersion: tls.VersionTLS12})
		if err != nil {
			t.Fatal("listener lost during panel outage", err)
		}
		c.Close()
	}
	gaps, err := queue.Gaps()
	if err != nil || len(gaps) != 0 {
		t.Fatal("unexpected gap during panel outage")
	}
	configStatus.Store(200)
	if err := Sync(context.Background(), panel, reporter, fleet, machine, queue); err != nil {
		t.Fatal("same revision could not recover", err)
	}
	<-heartbeats // 429
	<-heartbeats // 503
	<-heartbeats // HTTP 200 with interrupted body
	recovered := <-heartbeats
	if len(versions) != 2 || versions[0] != "0.1.0-rc.2" || versions[1] != versions[0] {
		t.Fatal("expected version only on initial apply and successful unchanged sync", versions)
	}
	if len(recovered.Logs) != 4 || recovered.Logs[3].Code != "sync_retry" || recovered.Logs[3].Status != 0 || recovered.Logs[1].Status != 429 || recovered.Logs[2].Status != 503 || recovered.Logs[2].Code != "sync_retry" {
		t.Fatal("missing retry logs on reconnect")
	}
	heartbeatStatus.Store(401)
	if err := Sync(context.Background(), panel, reporter, fleet, machine, queue); err == nil {
		t.Fatal("heartbeat revocation ignored")
	}
	stopped()
	heartbeatStatus.Store(200)
	if err := Sync(context.Background(), panel, reporter, fleet, machine, queue); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := Run(ctx, panel, reporter, fleet, machine, queue); !errors.Is(err, context.Canceled) {
		t.Fatal("cancel ignored")
	}
	stopped()
	// Run must deliver the persisted backlog automatically, not just capture it.
	runCtx, stopRun := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Run(runCtx, panel, reporter, fleet, machine, queue) }()
	select {
	case <-deliveries:
	case <-time.After(5 * time.Second):
		stopRun()
		t.Fatal("managed loop did not deliver usage")
	}
	stopRun()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("managed delivery did not stop")
	}
	stopped()
	// A permanent usage rejection stops the core and preserves pending data.
	usageStatus.Store(401)
	rejectCtx, cancelReject := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelReject()
	var requestError *control.RequestError
	err = Run(rejectCtx, panel, reporter, fleet, machine, queue)
	if !errors.As(err, &requestError) || requestError.Status != 401 {
		t.Fatalf("usage rejection not propagated: %v", err)
	}
	stopped()
	if pending, err := queue.Peek(); err != nil || pending == nil {
		t.Fatal("rejected usage was discarded")
	}
}
