package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/usagequeue"
	"path/filepath"
	"testing"
)

func TestBackupUsageCommand(t *testing.T) {
	root := t.TempDir()
	os.Chmod(root, 0700)
	origin := "http://127.0.0.1:8788"
	machine := "11111111-1111-4111-8111-111111111111"
	t.Setenv("PALSPROXY_PANEL_ORIGIN", origin)
	identityDir := filepath.Join(root, "identity")
	usageDir := filepath.Join(root, "usage")
	certDir := filepath.Join(root, "certs")
	os.Mkdir(usageDir, 0700)
	os.Mkdir(certDir, 0700)
	if _, err := control.LoadOrCreateIdentity(identityDir, origin, true); err != nil {
		t.Fatal(err)
	}
	config := managedConfig{MachineID: machine, IdentityDir: identityDir, UsageDir: usageDir, CertificateDir: certDir}
	data, err := json.Marshal(config)
	if err != nil {
		t.Fatal(err)
	}
	var payload map[string]any
	json.Unmarshal(data, &payload)
	payload["certificates"] = map[string]any{}
	data, _ = json.Marshal(payload)
	configPath := filepath.Join(root, "managed.json")
	if err := os.WriteFile(configPath, data, 0600); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "snapshot.db")
	args := []string{"--config", configPath, "--output", target, "--allow-local-http"}
	if err := backupUsage(args, io.Discard); err == nil {
		t.Fatal("missing database was silently created")
	}
	binding := sha256.Sum256([]byte(origin + "\n" + machine))
	queue, err := usagequeue.Open(usageDir, hex.EncodeToString(binding[:]))
	if err != nil {
		t.Fatal(err)
	}
	if err := backupUsage(args, io.Discard); err == nil {
		t.Fatal("backup acquired live agent database")
	}
	queue.Close()
	if err := backupUsage(args, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := backupUsage(args, io.Discard); err == nil {
		t.Fatal("backup overwrote snapshot")
	}
}
