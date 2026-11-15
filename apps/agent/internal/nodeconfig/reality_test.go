package nodeconfig

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func TestRealityPrivateConfiguration(t *testing.T) {
	for _, protocol := range []string{"vless", "trojan"} {
		t.Run(protocol, func(t *testing.T) {
			machine := "11111111-1111-4111-8111-111111111111"
			node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, RealityPrivateKey: base64.RawURLEncoding.EncodeToString(make([]byte, 32)), Settings: Settings{Protocol: protocol, Security: "reality", Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "target.example.invalid", RealityTarget: "target.example.invalid:443", RealityShortID: "0123456789abcdef"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: "44444444-4444-4444-8444-444444444444"}}}
			if protocol == "trojan" {
				node.Members[0].Password = strings.Repeat("a", 64)
			}
			encode := func(n Node) []byte {
				data, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
				if err != nil {
					t.Fatal(err)
				}
				return data
			}
			checked, err := Parse(encode(node), machine)
			if err != nil {
				t.Fatal(err)
			}
			if checked.Nodes[0].Settings.UsesTLS() {
				t.Fatal("Reality requested local certificate")
			}
			for _, change := range []func(*Node){
				func(n *Node) { n.RealityPrivateKey = "" },
				func(n *Node) { n.RealityPublicKey = base64.RawURLEncoding.EncodeToString(make([]byte, 32)) },
				func(n *Node) { n.RealityPrivateKey = "private-secret" },
				func(n *Node) { n.Settings.Security = "tls" },
				func(n *Node) { n.Settings.Security = "" },
				func(n *Node) { n.Settings.Protocol = "vmess" },
				func(n *Node) { n.Settings.CertificateRef = "main" },
				func(n *Node) { n.Settings.Network = "ws" },
				func(n *Node) { n.Settings.RealityTarget = "/tmp/socket" },
				func(n *Node) { n.Settings.RealityShortID = "odd" },
				func(n *Node) { n.IssuedCertificate = &IssuedCertificateBinding{} },
			} {
				invalid := node
				change(&invalid)
				if _, err := Parse(encode(invalid), machine); err == nil {
					t.Fatal("invalid Reality settings accepted")
				}
			}
			for _, field := range []string{"security", "reality_target", "reality_short_id"} {
				var wire map[string]any
				if err := json.Unmarshal(encode(node), &wire); err != nil {
					t.Fatal(err)
				}
				settings := wire["nodes"].([]any)[0].(map[string]any)["settings"].(map[string]any)
				settings[field] = nil
				data, err := json.Marshal(wire)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := Parse(data, machine); err == nil {
					t.Fatal("null setting accepted", field)
				}
			}
			invalid := node
			invalid.RealityPrivateKey = "private-secret"
			if _, err := Parse(encode(invalid), machine); err == nil || bytes.Contains([]byte(err.Error()), []byte(invalid.RealityPrivateKey)) {
				t.Fatal("configuration error did not redact private key")
			}

		})
	}
}

func TestH2HostListWire(t *testing.T) {
	const machine = "11111111-1111-4111-8111-111111111111"
	settings := map[string]any{"protocol": "vmess", "listen": "127.0.0.1", "port": 443, "server": "node.example.invalid", "server_port": 443, "server_name": "node.example.invalid", "certificate_ref": "main", "network": "h2", "h2_hosts": []string{"one.invalid", "two.invalid"}}
	check := func(extra map[string]any, want bool) {
		t.Helper()
		next := map[string]any{}
		for k, v := range settings {
			next[k] = v
		}
		for k, v := range extra {
			next[k] = v
		}
		raw, _ := json.Marshal(map[string]any{"machine_id": machine, "revision": 1, "nodes": []any{map[string]any{"node_id": "22222222-2222-4222-8222-222222222222", "machine_id": machine, "revision": 1, "settings": next, "members": []any{map[string]any{"member_id": "33333333-3333-4333-8333-333333333333", "password": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}}}}})
		got, err := Parse(raw, machine)
		if (err == nil) != want {
			t.Fatalf("admission %v", err)
		}
		if want && len(got.Nodes[0].Settings.H2Hosts) != 2 {
			t.Fatal("lost hosts")
		}
	}
	check(nil, true)
	for _, extra := range []map[string]any{{"h2_hosts": nil}, {"h2_hosts": []string{}}, {"h2_host": ""}, {"network": "tcp"}, {"h2_hosts": []string{"one.invalid", "ONE.invalid"}}, {"h2_hosts": []any{4, "two.invalid"}}, {"h2_hosts": []string{"bad\r\nhost"}}} {
		check(extra, false)
	}
}
