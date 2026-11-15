package nodeconfig

import (
	"encoding/json"
	"palsproxy/agent/internal/xhttpconfig"
	"strings"
	"testing"
)

func TestXHTTPSnapshotAdmission(t *testing.T) {
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		machine := "11111111-1111-4111-8111-111111111111"
		password := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
		if protocol == "trojan" {
			password = strings.Repeat("a", 64)
		}
		n := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main", Network: "xhttp", XHTTPPath: "/proxy", XHTTPHost: "node.example.invalid", XHTTPMode: "stream-up"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: password}}}
		check := func(n Node, want bool) {
			t.Helper()
			raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
			got, err := Parse(raw, machine)
			if (err == nil) != want {
				t.Fatalf("admission: %v", err)
			}
			if want && got.Nodes[0].Settings.XHTTPMode != n.Settings.XHTTPMode {
				t.Fatal("mode lost")
			}
		}
		check(n, true)
		n.Settings.XHTTPExtra = xhttpconfig.Extra{"xPaddingBytes": json.RawMessage(`"200-300"`)}
		check(n, true)
		for _, change := range []func(*Settings){func(s *Settings) { s.Network = "tcp" }, func(s *Settings) { s.WebSocketPath = "/mixed" }, func(s *Settings) { s.HTTPUpgradeHost = "mixed.invalid" }, func(s *Settings) { s.GRPCServiceName = "mixed" }, func(s *Settings) { s.Flow = "xtls-rprx-vision" }, func(s *Settings) { s.XHTTPMode = "invalid" }, func(s *Settings) { s.XHTTPExtra = xhttpconfig.Extra{"headers": json.RawMessage(`{}`)} }, func(s *Settings) {
			s.XHTTPExtra = xhttpconfig.Extra{"uplinkDataPlacement": json.RawMessage(`"header"`)}
		}} {
			changed := n
			change(&changed.Settings)
			check(changed, false)
		}
		raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		for _, key := range []string{"xhttp_path", "xhttp_host", "xhttp_mode", "xhttp_extra"} {
			var wire map[string]any
			_ = json.Unmarshal(raw, &wire)
			wire["nodes"].([]any)[0].(map[string]any)["settings"].(map[string]any)[key] = nil
			invalid, _ := json.Marshal(wire)
			if _, err := Parse(invalid, machine); err == nil {
				t.Fatal("accepted null field", key)
			}
		}
	}
}
