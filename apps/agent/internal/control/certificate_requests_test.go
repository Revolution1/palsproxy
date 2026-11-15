package control

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"palsproxy/agent/internal/certrequest"
	"strings"
	"testing"
)

func TestCertificateTasksValidateAndReplayLocalCSR(t *testing.T) {
	intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
	mode := "valid"
	var received []certrequest.Public
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
			t.Error("missing machine identity")
		}
		if mode == "redirect" {
			w.Header().Set("Location", "https://untrusted.invalid")
			w.WriteHeader(302)
			return
		}
		if strings.HasSuffix(r.URL.Path, "/certificate-tasks") {
			items := []certrequest.Intent{intent}
			if mode == "duplicate" {
				items = append(items, intent)
			}
			if mode == "foreign" {
				items[0].MachineID = "44444444-4444-4444-8444-444444444444"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": items})
			return
		}
		var request certrequest.Public
		if json.NewDecoder(r.Body).Decode(&request) != nil {
			t.Error("bad public request")
		}
		received = append(received, request)
		hash := request.SHA256
		if mode == "wrong-ack" {
			hash = strings.Repeat("0", 64)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"request_id": request.RequestID, "state": "csr_ready", "csr_sha256": hash})
	}))
	defer server.Close()
	p, err := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	ctx := context.Background()
	tasks, err := p.CertificateRequests(ctx, intent.MachineID)
	if err != nil || len(tasks) != 1 {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	store, err := certrequest.Open(dir, server.URL, intent.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	public, err := store.Prepare(tasks[0])
	if err != nil {
		t.Fatal(err)
	}
	mode = "wrong-ack"
	if p.SendCertificateRequest(ctx, public) == nil {
		t.Fatal("accepted mismatched acknowledgement")
	}
	retry, err := store.Prepare(tasks[0])
	if err != nil || retry != public {
		t.Fatal("retry regenerated key")
	}
	mode = "valid"
	if err := p.SendCertificateRequest(ctx, retry); err != nil {
		t.Fatal(err)
	}
	if len(received) != 2 || received[0] != received[1] {
		t.Fatal("retry changed request")
	}
	for _, invalid := range []string{"duplicate", "foreign", "redirect"} {
		mode = invalid
		if _, err := p.CertificateRequests(ctx, intent.MachineID); err == nil {
			t.Fatalf("accepted %s", invalid)
		}
	}
}
