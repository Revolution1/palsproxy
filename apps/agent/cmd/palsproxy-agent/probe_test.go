package main

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProbeRegistryRejectsUnregisteredWorkWithoutOutput(t *testing.T) {
	path := filepath.Join(t.TempDir(), "probe.json")
	data := []byte(`{"store_dir":"unused","target":"https://example.com/","daily_limit":10,"nodes":[{"id":"known","password":"DO-NOT-PRINT"}]}`)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	err := probeCommand(context.Background(), []string{"--config", path, "--node", "other", "--attempt", "test"}, &out)
	if err == nil || err.Error() != "node is not registered for probing" || out.Len() != 0 || strings.Contains(err.Error(), "DO-NOT-PRINT") {
		t.Fatal(err, out.String())
	}
	os.Chmod(path, 0644)
	err = probeCommand(context.Background(), []string{"--config", path, "--node", "known"}, &out)
	if err == nil || err.Error() != "probe registry must be private and regular" {
		t.Fatal(err)
	}
}
