package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestH2SnapshotAdmission(t *testing.T) {
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		machine := "11111111-1111-4111-8111-111111111111"
		password := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
		if protocol == "trojan" {
			password = strings.Repeat("a", 64)
		}
		n := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main", Network: "h2", H2Path: "/proxy", H2Host: "node.example.invalid"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: password}}}
		check := func(n Node, want bool) {
			t.Helper()
			raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
			got, err := Parse(raw, machine)
			if (err == nil) != want {
				t.Fatalf("admission: %v", err)
			}
			if want && got.Nodes[0].Settings.H2Path != n.Settings.H2Path {
				t.Fatal("H2 path lost")
			}
		}
		check(n, true)
		for _, change := range []func(*Settings){func(s *Settings) { s.Network = "tcp" }, func(s *Settings) { s.WebSocketPath = "/mixed" }, func(s *Settings) { s.HTTPUpgradeHost = "mixed.invalid" }, func(s *Settings) { s.GRPCServiceName = "mixed" }, func(s *Settings) { s.Flow = "xtls-rprx-vision" }, func(s *Settings) { s.H2Host = "bad\nhost" }} {
			changed := n
			change(&changed.Settings)
			check(changed, false)
		}
		raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		for _, key := range []string{"h2_path", "h2_host"} {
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
