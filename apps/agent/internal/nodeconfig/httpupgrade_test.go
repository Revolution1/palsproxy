package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestHTTPUpgradeSnapshotAdmission(t *testing.T) {
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			machine := "11111111-1111-4111-8111-111111111111"
			credential := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
			if protocol == "trojan" {
				credential = strings.Repeat("a", 64)
			}
			n := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 8443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main", Network: "httpupgrade", HTTPUpgradePath: "/palsproxy", HTTPUpgradeHost: "node.example.invalid"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: credential}}}
			check := func(n Node, want bool) {
				t.Helper()
				raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
				parsed, err := Parse(raw, machine)
				if (err == nil) != want {
					t.Fatalf("admission: %v", err)
				}
				if want && parsed.Nodes[0].Settings.HTTPUpgradePath != n.Settings.HTTPUpgradePath {
					t.Fatal("HTTPUpgrade path lost")
				}
			}
			check(n, true)
			unnamed := n
			unnamed.Settings.HTTPUpgradePath = ""
			check(unnamed, true)
			for _, mutate := range []func(*Settings){
				func(s *Settings) { s.Network = "tcp" }, func(s *Settings) { s.Network = "ws" },
				func(s *Settings) { s.WebSocketPath = "/ignored" }, func(s *Settings) { s.WebSocketHost = "ignored.invalid" },
				func(s *Settings) { s.HTTPUpgradeHost = "bad\nname" }, func(s *Settings) { s.Flow = "xtls-rprx-vision" },
				func(s *Settings) { s.Protocol = "anytls" },
			} {
				changed := n
				mutate(&changed.Settings)
				check(changed, false)
			}
		})
	}
}
