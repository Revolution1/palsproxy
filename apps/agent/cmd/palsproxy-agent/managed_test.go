package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
)

func TestManagedCommandAuthenticatesMachineAndStops(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	snapshot := nodeconfig.Snapshot{MachineID: machine, Nodes: []nodeconfig.Node{}}
	heartbeat := make(chan struct{}, 1)
	prepared := make(chan struct{}, 1)
	issued := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/agent/issued-certificates":
			json.NewEncoder(w).Encode(map[string]any{"machine_id": machine, "items": []any{}})
			select {
			case issued <- struct{}{}:
			default:
			}
		case "/api/v1/agent/certificate-tasks":
			json.NewEncoder(w).Encode(map[string]any{"machine_id": machine, "items": []any{}})
			select {
			case prepared <- struct{}{}:
			default:
			}
		case "/api/v1/agent/control-snapshot":
			json.NewEncoder(w).Encode(map[string]any{"configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
		case "/api/v1/agent/exchange", "/api/v1/agent/telemetry":
			if strings.HasSuffix(r.URL.Path, "/exchange") {
				json.NewEncoder(w).Encode(map[string]any{"accepted": true, "presence_status": "not_reported", "configuration": snapshot, "tasks": map[string]bool{"certificate_requests": true, "issued_certificates": true}})
			} else {
				w.Write([]byte(`{"accepted":true}`))
			}
			select {
			case heartbeat <- struct{}{}:
			default:
			}
		default:
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	root := t.TempDir()
	os.Chmod(root, 0700)
	for _, name := range []string{"usage", "certs"} {
		if err := os.Mkdir(filepath.Join(root, name), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := control.LoadOrCreateIdentity(filepath.Join(root, "identity"), server.URL, true); err != nil {
		t.Fatal(err)
	}
	config := map[string]any{"machine_id": machine, "identity_dir": filepath.Join(root, "identity"), "usage_dir": filepath.Join(root, "usage"), "certificate_dir": filepath.Join(root, "certs"), "certificates": map[string]any{}}
	path := filepath.Join(root, "managed.json")
	save := func() {
		t.Helper()
		data, _ := json.Marshal(config)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	save()
	t.Setenv("PALSPROXY_PANEL_ORIGIN", server.URL)
	t.Setenv("PALSPROXY_MACHINE_TOKEN", "")
	config["machine_id"] = "22222222-2222-4222-8222-222222222222"
	save()
	if err := managedCommand(context.Background(), []string{"--config", path, "--allow-local-http"}, io.Discard); err == nil {
		t.Fatal("foreign machine accepted")
	}
	if _, err := os.Stat(filepath.Join(root, "usage", "usage.db")); !os.IsNotExist(err) {
		t.Fatal("queue opened before machine validation")
	}
	config["machine_id"] = machine
	save()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- managedCommand(ctx, []string{"--config", path, "--allow-local-http"}, io.Discard) }()
	select {
	case <-heartbeat:
	case <-time.After(5 * time.Second):
		t.Fatal("CLI did not enter managed control loop")
	}
	select {
	case <-prepared:
	case <-time.After(5 * time.Second):
		t.Fatal("managed CLI did not poll certificate tasks")
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("CLI did not shut down")
	}
	select {
	case <-issued:
		t.Fatal("unconfigured trust polled issued certificates")
	default:
	}
	// Explicit trust enables reception on restart without changing external aliases.
	caKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	trustPath := filepath.Join(root, "issued-ca.pem")
	if err := os.WriteFile(trustPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0600); err != nil {
		t.Fatal(err)
	}
	config["issued_certificate_ca"] = trustPath
	save()
	// Closed resources allow a second invocation; no leaked queue lock.
	ctx2, cancel2 := context.WithTimeout(context.Background(), time.Second)
	defer cancel2()
	err = managedCommand(ctx2, []string{"--config", path, "--allow-local-http"}, io.Discard)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("restart failed: %v", err)
	}
	select {
	case <-issued:
	default:
		t.Fatal("configured receiver did not poll")
	}
	config["issued_certificate_ca"] = "system"
	save()
	if _, err := loadManagedConfig(path); err != nil {
		t.Fatal("system trust configuration rejected", err)
	}
	ctx3, cancel3 := context.WithTimeout(context.Background(), time.Second)
	defer cancel3()
	if err := managedCommand(ctx3, []string{"--config", path, "--allow-local-http"}, io.Discard); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("system trust receiver did not run: %v", err)
	}
	select {
	case <-issued:
	default:
		t.Fatal("system trust receiver did not poll")
	}
	config["issued_certificate_ca"] = "relative.pem"
	save()
	if _, err := loadManagedConfig(path); err == nil {
		t.Fatal("relative receive CA path accepted")
	}
	config["issued_certificate_ca"] = filepath.Join(root, "missing.pem")
	save()
	if err := managedCommand(context.Background(), []string{"--config", path, "--allow-local-http"}, io.Discard); err == nil {
		t.Fatal("missing receive CA accepted")
	}
	if err := os.Chmod(path, 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := loadManagedConfig(path); err == nil {
		t.Fatal("public config accepted")
	}
}

func TestManagedConfigRejectsMalformedInput(t *testing.T) {
	for _, body := range []string{`{}`, `{"machine_id":"bad"}`, `{"unknown":"secret"}`, `{} {}`} {
		path := filepath.Join(t.TempDir(), "config.json")
		os.WriteFile(path, []byte(body), 0600)
		if _, err := loadManagedConfig(path); err == nil {
			t.Fatal("invalid config accepted")
		}
	}
}

func TestManagedCertificateStorageIsPrivateAndOutsideUsage(t *testing.T) {
	root := t.TempDir()
	config := managedConfig{MachineID: "11111111-1111-4111-8111-111111111111", IdentityDir: filepath.Join(root, "identity"), UsageDir: filepath.Join(root, "usage"), CertificateDir: filepath.Join(root, "certificates")}
	for _, dir := range []string{config.IdentityDir, config.UsageDir, config.CertificateDir} {
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	store, err := openManagedCertificateRequests(config, "https://panel.example.invalid")
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	directory := filepath.Join(config.CertificateDir, "requests")
	info, err := os.Stat(directory)
	if err != nil || info.Mode().Perm() != 0700 {
		t.Fatal("request directory is not private")
	}
	info, err = os.Stat(filepath.Join(directory, "certificate-requests.db"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("key database is not private")
	}
	if _, err := openManagedCertificateRequests(config, "https://other.example.invalid"); err == nil {
		t.Fatal("foreign origin reused private keys")
	}
	config.CertificateDir = filepath.Join(config.UsageDir, "certificates")
	os.Mkdir(config.CertificateDir, 0700)
	if _, err := openManagedCertificateRequests(config, "https://panel.example.invalid"); err == nil {
		t.Fatal("private keys allowed inside usage backup tree")
	}
	alias := filepath.Join(root, "alias")
	if err := os.Symlink(config.CertificateDir, alias); err != nil {
		t.Fatal(err)
	}
	config.CertificateDir = alias
	if _, err := openManagedCertificateRequests(config, "https://panel.example.invalid"); err == nil {
		t.Fatal("symlink bypassed backup separation")
	}
	config.CertificateDir = filepath.Join(root, "new-certificates")
	os.Mkdir(config.CertificateDir, 0700)
	if err := os.Symlink(directory, filepath.Join(config.CertificateDir, "requests")); err != nil {
		t.Fatal(err)
	}
	if _, err := openManagedCertificateRequests(config, "https://panel.example.invalid"); err == nil {
		t.Fatal("request directory symlink accepted")
	}
}
