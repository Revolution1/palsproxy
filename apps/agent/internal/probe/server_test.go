package probe

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
)

func TestExecutorHTTPRecoveryAndPolicy(t *testing.T) {
	directory := t.TempDir()
	if err := os.Chmod(directory, 0700); err != nil {
		t.Fatal(err)
	}
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	node := testNode()
	node.TargetIP = "93.184.216.34"
	config := Config{Point: "test-region", Target: "https://target.example.test/", TargetIP: node.TargetIP, DailyLimit: 10, Nodes: []Node{node}}
	executor, err := NewExecutor(config, store)
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	executor.runner.resolve = func(context.Context, string) ([]net.IPAddr, error) { calls.Add(1); return nil, context.Canceled }
	token := strings.Repeat("k", 32)
	handler := Handler(token, executor)
	input := ExecuteInput{RequestID: uuid.NewString(), Node: node, RecoverOnly: true}
	request := func(input ExecuteInput, auth string, extra string) *httptest.ResponseRecorder {
		data, _ := json.Marshal(input)
		r := httptest.NewRequest(http.MethodPost, "/v1/probe", bytes.NewBufferString(string(data)+extra))
		r.Header.Set("Authorization", "Bearer "+auth)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	unknown := request(input, token, "")
	if unknown.Code != 200 || !strings.Contains(unknown.Body.String(), "probe_result_unknown") || calls.Load() != 0 {
		t.Fatal(unknown, calls.Load())
	}
	if !strings.Contains(unknown.Body.String(), config.Target) {
		t.Fatal("missing target metadata")
	}
	if request(input, "wrong", "").Code != 401 || request(input, token, "{}").Code != 400 {
		t.Fatal("authentication or strict decoding")
	}
	changed := input
	changed.Node.Host = "other.example.test"
	if request(changed, token, "").Code != 403 {
		t.Fatal("endpoint bypass")
	}
	changed = input
	changed.Node.TargetIP = "1.1.1.1"
	if request(changed, token, "").Code != 403 {
		t.Fatal("target bypass")
	}
	input.RecoverOnly = false
	original := request(input, token, "")
	if original.Code != 200 || calls.Load() != 1 {
		t.Fatal(original, calls.Load())
	}
	input.RecoverOnly = true
	replay := request(input, token, "")
	if replay.Body.String() != original.Body.String() || calls.Load() != 1 {
		t.Fatal("receipt replay changed", replay.Body.String())
	}
	changed = input
	changed.Node.Password = strings.Repeat("x", 32)
	if request(changed, token, "").Code != 409 {
		t.Fatal("intent conflict")
	}
	if strings.Contains(original.Body.String(), node.Password) || strings.Contains(original.Body.String(), node.Username) {
		t.Fatal("credential disclosure")
	}
}

func TestPinnedTargetMustMatchPublicDNS(t *testing.T) {
	runner := New()
	runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
		return []net.IPAddr{{IP: net.ParseIP("93.184.216.34")}}, nil
	}
	if _, err := runner.pin(context.Background(), "target.example.test", "1.1.1.1"); err == nil {
		t.Fatal("DNS mismatch accepted")
	}
	if ip, err := runner.pin(context.Background(), "target.example.test", "93.184.216.34"); err != nil || ip != "93.184.216.34" {
		t.Fatal(ip, err)
	}
}
