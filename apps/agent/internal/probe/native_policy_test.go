package probe

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"os"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"sync/atomic"
	"testing"
)

func TestNativeProbeRegistrationAndIndependentDownloadPolicy(t *testing.T) {
	node := testNode()
	node.Protocol = "vless"
	node.TLS = true
	node.ServerName = "example.com"
	node.Password = strings.Repeat("a", 64)
	node.Connection = &core.DiagnosticConnection{Settings: nodeconfig.Settings{Protocol: "vless", Security: "tls", Network: "tcp", Server: node.Host, ServerPort: node.Port, ServerName: node.ServerName}}
	directory := t.TempDir()
	if err := os.Chmod(directory, 0o700); err != nil {
		t.Fatal(err)
	}
	store, err := Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	executor, err := NewExecutor(Config{Point: "policy", Target: "https://example.com/", TargetIP: "93.184.216.34", DailyLimit: 10, Nodes: []Node{node}}, store)
	if err != nil {
		t.Fatal(err)
	}
	var resolutions, dials atomic.Int32
	executor.runner.resolve = func(context.Context, string) ([]net.IPAddr, error) {
		resolutions.Add(1)
		return nil, errors.New("unexpected DNS")
	}
	changed := node
	copy, err := core.CloneDiagnosticConnection(node.Connection)
	if err != nil {
		t.Fatal(err)
	}
	changed.Connection = &copy
	copy.Settings.Network = "ws"
	if _, err := executor.Execute(context.Background(), ExecuteInput{RequestID: node.ID, Node: changed}); err == nil || err.Error() != "probe_node_not_registered" || resolutions.Load() != 0 {
		t.Fatal("unregistered transport reached networking")
	}
	copy.Settings.Network = "tcp"
	copy.RealityPublicKey = "unexpected-public-key"
	if _, err := executor.Execute(context.Background(), ExecuteInput{RequestID: node.ID, Node: changed}); err == nil || err.Error() != "probe_node_not_registered" {
		t.Fatal("unregistered public key allowed")
	}
	node.Connection.Settings.Network = "xhttp"
	node.Connection.Settings.XHTTPExtra = map[string]json.RawMessage{"downloadSettings": json.RawMessage(`{"address":"private.example.test","port":443,"network":"xhttp"}`)}
	runner := New()
	runner.resolve = func(_ context.Context, host string) ([]net.IPAddr, error) {
		ip := "93.184.216.34"
		if host == "private.example.test" {
			ip = "10.0.0.1"
		}
		return []net.IPAddr{{IP: net.ParseIP(ip)}}, nil
	}
	runner.dial = func(context.Context, string, string) (net.Conn, error) {
		dials.Add(1)
		return nil, errors.New("unexpected dial")
	}
	result := runner.Run(context.Background(), node, "https://example.com/")
	if result.Code != "probe_target_blocked" || dials.Load() != 0 {
		t.Fatal("independent download bypassed public-address pinning")
	}
}
