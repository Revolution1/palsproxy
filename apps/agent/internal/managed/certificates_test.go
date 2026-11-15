package managed

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
)

func TestCertificatePreparationPersistsBeforeSendAndRejectsStaleTasks(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: machine, NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
	stale := intent
	stale.RequestID = "44444444-4444-4444-8444-444444444444"
	stale.NodeRevision = 2
	snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{{ID: intent.NodeID, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "trojan", Listen: "127.0.0.1", Port: 8443, Server: "node.example.invalid", ServerPort: 443, ServerName: intent.ServerName, CertificateRef: "main"}, Members: []nodeconfig.Member{}}}}
	extra := snapshot.Nodes[0]
	extra.ID = "55555555-5555-4555-8555-555555555555"
	extra.Settings.Port = 8444
	snapshot.Nodes = append(snapshot.Nodes, extra)
	full := intent
	full.RequestID = "66666666-6666-4666-8666-666666666666"
	full.NodeID = extra.ID
	var mode atomic.Int32
	var received []certrequest.Public
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/agent/certificate-tasks":
			tasks := []certrequest.Intent{intent}
			if mode.Load() == 2 {
				tasks = []certrequest.Intent{stale}
			}
			if mode.Load() == 3 {
				tasks = []certrequest.Intent{full, intent}
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"machine_id": machine, "items": tasks})
		case "/api/v1/agent/control-snapshot":
			_ = json.NewEncoder(w).Encode(map[string]any{"configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
		case "/api/v1/agent/certificate-requests":
			var request certrequest.Public
			if json.NewDecoder(r.Body).Decode(&request) != nil {
				t.Error("bad request")
			}
			received = append(received, request)
			if mode.Load() == 0 {
				w.WriteHeader(503)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"request_id": request.RequestID, "state": "csr_ready", "csr_sha256": request.SHA256})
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
	directory := t.TempDir()
	if err := os.Chmod(directory, 0700); err != nil {
		t.Fatal(err)
	}
	store, err := certrequest.Open(directory, server.URL, machine)
	if err != nil {
		t.Fatal(err)
	}
	status, err := PrepareCertificates(context.Background(), panel, store, machine)
	if err == nil || status.State != "submission_failed" || len(received) != 1 {
		t.Fatal("unknown response was marked successful")
	}
	original, err := store.Prepare(intent)
	if err != nil || original != received[0] {
		t.Fatal("key/request not persisted before submission")
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = certrequest.Open(directory, server.URL, machine)
	if err != nil {
		t.Fatal(err)
	}
	mode.Store(1)
	status, err = PrepareCertificates(context.Background(), panel, store, machine)
	if err != nil || status.Submitted != 1 || status.State != "prepared" || len(received) != 2 || received[0] != received[1] {
		t.Fatal("restart did not replay original public request")
	}
	mode.Store(2)
	status, err = PrepareCertificates(context.Background(), panel, store, machine)
	if err != nil || status.Skipped != 1 || len(received) != 2 {
		t.Fatal("stale task was sent")
	}
	for i := 0; i < 127; i++ {
		retained := intent
		retained.RequestID = uuid.NewString()
		if _, err := store.Prepare(retained); err != nil {
			t.Fatal(err)
		}
	}
	mode.Store(3)
	status, err = PrepareCertificates(context.Background(), panel, store, machine)
	if err == nil || status.Failed != 1 || status.Submitted != 1 || len(received) != 3 || received[2] != original {
		t.Fatal("full storage prevented an existing request retry")
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	db, err := bolt.Open(filepath.Join(directory, "certificate-requests.db"), 0600, &bolt.Options{ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.View(func(tx *bolt.Tx) error {
		if tx.Bucket([]byte("requests-v1")).Get([]byte(stale.RequestID)) != nil {
			return errors.New("stale task generated a key")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}
func TestCertificateLoopBacksOffReportsChangesAndStopsForRevokedIdentity(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		if n < 3 {
			w.WriteHeader(503)
		} else {
			w.WriteHeader(401)
		}
	}))
	defer server.Close()
	panel, err := control.NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	if err != nil {
		t.Fatal(err)
	}
	defer panel.Close()
	directory := t.TempDir()
	os.Chmod(directory, 0700)
	store, err := certrequest.Open(directory, server.URL, machine)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	reports := 0
	started := time.Now()
	err = prepareCertificateLoop(ctx, panel, store, machine, func(s CertificatePreparation) {
		reports++
		if s.State != "poll_failed" {
			t.Error("unexpected status")
		}
	}, 10*time.Millisecond, 20*time.Millisecond)
	var requestError *control.RequestError
	if !errors.As(err, &requestError) || requestError.Status != 401 || calls.Load() != 3 || reports != 1 || time.Since(started) < 40*time.Millisecond {
		t.Fatal("backoff, deduplication or auth rejection failed")
	}
}
func TestCertificateLoopCancelsPendingNetworkRequest(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	started := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { close(started); <-r.Context().Done() }))
	defer server.Close()
	panel, err := control.NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	if err != nil {
		t.Fatal(err)
	}
	defer panel.Close()
	directory := t.TempDir()
	os.Chmod(directory, 0700)
	store, err := certrequest.Open(directory, server.URL, machine)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- prepareCertificateLoop(ctx, panel, store, machine, nil, time.Second, time.Minute) }()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("request did not start")
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("certificate loop did not stop")
	}
}
