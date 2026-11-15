package control

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"palsproxy/agent/internal/certrequest"
)

func TestIssuedCertificateTransportRequiresOriginalPublicRequest(t *testing.T) {
	intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
	mode := "valid"
	var public certrequest.Public
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
			t.Error("incorrect machine request")
		}
		if mode == "revoked" {
			w.WriteHeader(401)
			return
		}
		if r.URL.Path == "/api/v1/agent/issued-certificates" {
			items := []certrequest.Intent{intent}
			if mode == "duplicate" {
				items = append(items, intent)
			}
			json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": items})
			return
		}
		result := map[string]any{"request_id": intent.RequestID, "machine_id": intent.MachineID, "node_id": intent.NodeID, "node_revision": intent.NodeRevision, "server_name": intent.ServerName, "csr_sha256": public.SHA256, "chain_pem": "untrusted transport until local verification", "fingerprint_sha256": strings.Repeat("b", 64), "not_before": "2026-11-05T00:00:00Z", "not_after": "2026-12-05T00:00:00Z"}
		switch mode {
		case "wrong-node":
			result["node_revision"] = 2
		case "wrong-csr":
			result["csr_sha256"] = strings.Repeat("c", 64)
		case "issuer":
			result["claim_id"] = "secret"
		case "oversized":
			result["chain_pem"] = strings.Repeat("x", 2*1024*1024)
		case "dates":
			result["not_after"] = "2020-01-01T00:00:00Z"
		}
		json.NewEncoder(w).Encode(result)
	}))
	defer server.Close()
	panel, err := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
	if err != nil {
		t.Fatal(err)
	}
	defer panel.Close()
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	store, err := certrequest.Open(dir, server.URL, intent.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	public, err = store.Prepare(intent)
	if err != nil {
		t.Fatal(err)
	}
	if items, err := panel.IssuedCertificateRequests(context.Background(), intent.MachineID); err != nil || len(items) != 1 {
		t.Fatal(items, err)
	}
	mode = "duplicate"
	if _, err := panel.IssuedCertificateRequests(context.Background(), intent.MachineID); err == nil {
		t.Fatal("duplicate accepted")
	}
	mode = "valid"
	if result, err := panel.FetchIssuedCertificate(context.Background(), public); err != nil || result.CSRHash != public.SHA256 {
		t.Fatal(result, err)
	}
	for _, bad := range []string{"wrong-node", "wrong-csr", "issuer", "oversized", "dates", "revoked"} {
		mode = bad
		if _, err := panel.FetchIssuedCertificate(context.Background(), public); err == nil {
			t.Fatal("invalid transport accepted", bad)
		}
	}
}
