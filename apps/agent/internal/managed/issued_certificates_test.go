package managed

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
)

func TestReceiverVerifiesBeforeSavingAndNeverReplacesMissingKey(t *testing.T) {
	intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
	var response control.IssuedCertificate
	calls := 0
	active := true
	denied := false
	detailCalls := 0
	failAck := true
	ackCalls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
			t.Error("missing credential")
		}
		if strings.HasSuffix(r.URL.Path, "/received") {
			ackCalls++
			if failAck {
				w.WriteHeader(503)
				return
			}
			if r.Method != http.MethodPost {
				t.Error("receipt must use POST")
			}
			var ack map[string]any
			if err := json.NewDecoder(r.Body).Decode(&ack); err != nil {
				t.Error(err)
			}
			ack["state"] = "received"
			json.NewEncoder(w).Encode(ack)
			return
		}
		switch r.URL.Path {
		case "/api/v1/agent/certificate-tasks":
			json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": []any{}})
			return
		case "/api/v1/agent/issued-certificates":
			if denied {
				w.WriteHeader(401)
				return
			}
			json.NewEncoder(w).Encode(map[string]any{"machine_id": intent.MachineID, "items": []certrequest.Intent{intent}})
			return
		case "/api/v1/agent/control-snapshot":
			nodes := []nodeconfig.Node{}
			if active {
				nodes = append(nodes, nodeconfig.Node{ID: intent.NodeID, MachineID: intent.MachineID, Revision: intent.NodeRevision, Settings: nodeconfig.Settings{Protocol: "trojan", Listen: "127.0.0.1", Port: 8443, Server: intent.ServerName, ServerPort: 443, ServerName: intent.ServerName, CertificateRef: "main"}, Members: []nodeconfig.Member{}})
			}
			json.NewEncoder(w).Encode(map[string]any{"configuration": nodeconfig.Snapshot{MachineID: intent.MachineID, Revision: 1, Nodes: nodes}, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
			return
		}
		detailCalls++
		json.NewEncoder(w).Encode(response)
	}))
	defer server.Close()
	panel, err := control.NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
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
	if _, err = ReceiveCertificate(context.Background(), panel, store, intent, nil); err == nil || calls != 0 {
		t.Fatal("missing original key caused a download")
	}
	public, err := store.Prepare(intent)
	if err != nil {
		t.Fatal(err)
	}
	block, _ := pem.Decode([]byte(public.CSR))
	csr, err := x509.ParseCertificateRequest(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	ca, _ = x509.ParseCertificate(der)
	roots := x509.NewCertPool()
	roots.AddCert(ca)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{intent.ServerName}, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(30 * time.Minute)}
	der, err = x509.CreateCertificate(rand.Reader, leaf, ca, csr.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(der)
	chain := append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: ca.Raw})...)
	response = control.IssuedCertificate{Intent: intent, CSRHash: public.SHA256, ChainPEM: string(chain), Fingerprint: strings.Repeat("0", 64), NotBefore: leaf.NotBefore.Format(time.RFC3339), NotAfter: leaf.NotAfter.Format(time.RFC3339)}
	if _, err = ReceiveCertificate(context.Background(), panel, store, intent, roots); err == nil {
		t.Fatal("wrong fingerprint accepted")
	}
	if _, err = store.Certificate(intent, roots, now); err == nil {
		t.Fatal("failed evidence was saved")
	}
	response.Fingerprint = hex.EncodeToString(sum[:])
	lost, err := ReceivePendingCertificates(context.Background(), panel, store, intent.MachineID, roots)
	if err == nil || lost.Received != 0 || ackCalls != 1 {
		t.Fatal("lost receipt claimed success", lost, err)
	}
	downloads := detailCalls
	failAck = false
	received, err := ReceivePendingCertificates(context.Background(), panel, store, intent.MachineID, roots)
	if err != nil || received.Cached != 1 || detailCalls != downloads || ackCalls != 2 {
		t.Fatal(received, err)
	}
	before := detailCalls
	cached, err := ReceivePendingCertificates(context.Background(), panel, store, intent.MachineID, roots)
	if err != nil || cached.Cached != 1 || detailCalls != before {
		t.Fatal("cached material downloaded again", cached, err)
	}
	active = false
	skipped, err := ReceivePendingCertificates(context.Background(), panel, store, intent.MachineID, roots)
	if err != nil || skipped.Skipped != 1 || detailCalls != before {
		t.Fatal("inactive configuration received material", skipped, err)
	}
	active = true
	ctx, cancel := context.WithCancel(context.Background())
	err = certificateLoop(ctx, panel, store, intent.MachineID, func(status CertificatePreparation) {
		if status.State != "awaiting_deployment" || status.Cached != 1 {
			t.Error("incorrect loop status", status)
		}
		cancel()
	}, time.Millisecond, time.Second, roots)
	if !errors.Is(err, context.Canceled) {
		t.Fatal("loop did not stop", err)
	}
	denied = true
	err = certificateLoop(context.Background(), panel, store, intent.MachineID, nil, time.Millisecond, time.Second, roots)
	var auth *control.RequestError
	if !errors.As(err, &auth) || auth.Status != 401 {
		t.Fatal("authorization loss did not stop loop", err)
	}
	denied = false
	result, err := ReceiveCertificate(context.Background(), panel, store, intent, roots)
	if err != nil || result.State != "awaiting_deployment" {
		t.Fatal(result, err)
	}
	retry, err := ReceiveCertificate(context.Background(), panel, store, intent, roots)
	if err != nil || retry != result {
		t.Fatal("retry replaced result", err)
	}
}
