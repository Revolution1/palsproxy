package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"os"
	"palsproxy/agent/internal/certrequest"
	"strings"
	"testing"
)

type failedCSRWriter struct{}

func (failedCSRWriter) Write([]byte) (int, error) { return 0, errors.New("fixture output closed") }
func TestPrepareCertificateRequestCommand(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	args := []string{"--state-dir", dir, "--panel-origin", "https://panel.example.invalid", "--machine-id", uuid.NewString(), "--node-id", uuid.NewString(), "--node-revision", "1", "--request-id", uuid.NewString(), "--server-name", "node.example.invalid"}
	var first bytes.Buffer
	if err := prepareCertificateRequest(args, &first); err != nil {
		t.Fatal(err)
	}
	var result certrequest.Public
	if err := json.Unmarshal(first.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.CSR == "" || strings.Contains(first.String(), "PRIVATE") {
		t.Fatal("unsafe or empty command output")
	}
	if err := prepareCertificateRequest(args, failedCSRWriter{}); err == nil {
		t.Fatal("ignored output failure")
	}
	var retry bytes.Buffer
	if err := prepareCertificateRequest(args, &retry); err != nil || retry.String() != first.String() {
		t.Fatal("lost output changed prepared request")
	}
	bad := append(append([]string{}, args...), "unexpected")
	if err := prepareCertificateRequest(bad, &retry); err == nil {
		t.Fatal("accepted unexpected argument")
	}
	args[3] = "http://panel.example.invalid"
	if err := prepareCertificateRequest(args, &retry); err == nil {
		t.Fatal("accepted insecure panel origin")
	}
	localArgs := append(append([]string{}, args...), "--allow-local-http")
	for _, origin := range []string{"http://panel.example.invalid", "http://localhost", "http://192.0.2.1"} {
		localArgs[3] = origin
		if prepareCertificateRequest(localArgs, &retry) == nil {
			t.Fatal("local test flag allowed non-loopback origin")
		}
	}
	localArgs[1] = t.TempDir()
	os.Chmod(localArgs[1], 0700)
	localArgs[3] = "http://127.0.0.1:12345"
	if err := prepareCertificateRequest(localArgs, &retry); err != nil {
		t.Fatal(err)
	}

}
