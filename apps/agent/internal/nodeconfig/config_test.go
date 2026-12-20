package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNodeConfigurationBoundaries(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: "trojan", Listen: "0.0.0.0", Port: 8443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: strings.Repeat("a", 64)}}}
	valid := Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{node}}
	encode := func(s Snapshot) []byte {
		data, err := json.Marshal(s)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	if _, err := Parse(encode(valid), machine); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func(*Node){
		func(n *Node) { n.MachineID = n.ID },
		func(n *Node) { n.Settings.CertificateRef = "../private.key" },
		func(n *Node) { n.Settings.Listen = "node.example.invalid" },
		func(n *Node) { n.Settings.Protocol = "unknown" },
		func(n *Node) { n.Settings.Port = 0 },
		func(n *Node) { n.Revision = 2 },
		func(n *Node) { n.Members = append(n.Members, n.Members[0]) },
		func(n *Node) { n.Members = nil },
	} {
		changed := node
		mutate(&changed)
		if _, err := Parse(encode(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{changed}}), machine); err == nil {
			t.Fatal("accepted invalid node")
		}
	}
	if _, err := Parse(encode(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{node, node}}), machine); err == nil {
		t.Fatal("accepted duplicate node")
	}
	unknown := strings.Replace(string(encode(valid)), `"certificate_ref":"main"`, `"certificate_ref":"main","allow_insecure":true`, 1)
	if _, err := Parse([]byte(unknown), machine); err == nil {
		t.Fatal("accepted unknown security field")
	}
}

func TestUUIDCredentialAndTLSBoundary(t *testing.T) {
	for _, protocol := range []string{"vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			machine := "11111111-1111-4111-8111-111111111111"
			node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}}}
			check := func(n Node, want bool) {
				t.Helper()
				raw, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
				if err != nil {
					t.Fatal(err)
				}
				_, err = Parse(raw, machine)
				if (err == nil) != want {
					t.Fatalf("unexpected admission result: %v", err)
				}
			}
			check(node, true)
			websocket := node
			websocket.Settings.Network = "ws"
			websocket.Settings.WebSocketPath = "/palsproxy?mode=test"
			websocket.Settings.WebSocketHost = "node.example.invalid"
			check(websocket, true)
			for _, mutate := range []func(*Node){
				func(n *Node) { n.Settings.Network = "grpc" },
				func(n *Node) { n.Settings.Network = "tcp" },
				func(n *Node) { n.Settings.WebSocketPath = "//foreign.invalid/path" },
				func(n *Node) { n.Settings.WebSocketPath = "/path?ed=2048" },
				func(n *Node) { n.Settings.WebSocketHost = "node.example.invalid/header" },
				func(n *Node) { n.Settings.Flow = "xtls-rprx-vision" },
			} {
				changed := websocket
				mutate(&changed)
				check(changed, false)
			}
			raw, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{websocket}})
			for _, field := range []string{"network", "ws_path", "ws_host"} {
				var wire map[string]any
				if err := json.Unmarshal(raw, &wire); err != nil {
					t.Fatal(err)
				}
				wire["nodes"].([]any)[0].(map[string]any)["settings"].(map[string]any)[field] = nil
				invalid, _ := json.Marshal(wire)
				if _, err := Parse(invalid, machine); err == nil {
					t.Fatal("accepted null transport field")
				}
			}

			flowNode := node
			flowNode.Settings.Flow = "xtls-rprx-vision"
			check(flowNode, protocol == "vless")
			flowNode.Settings.Flow = "unknown"
			check(flowNode, false)
			for _, mutate := range []func(*Node){
				func(n *Node) { n.Members[0].Password = strings.Repeat("a", 64) },
				func(n *Node) { n.Members[0].Password = strings.ToUpper(n.Members[0].Password) },
				func(n *Node) { n.Settings.ServerName = "" },
				func(n *Node) { n.Settings.CertificateRef = "" },
				func(n *Node) { n.Settings.Cipher = "aes-256-gcm" },
				func(n *Node) {
					n.Members = append(n.Members, Member{ID: "44444444-4444-4444-8444-444444444444", Password: n.Members[0].Password})
				},
			} {
				changed := node
				changed.Members = append([]Member(nil), node.Members...)
				mutate(&changed)
				check(changed, false)
			}
			for _, protocol := range []string{"trojan", "shadowsocks"} {
				changed := node
				changed.Settings.Protocol = protocol
				if protocol == "shadowsocks" {
					changed.Settings.ServerName = ""
					changed.Settings.CertificateRef = ""
					changed.Settings.Cipher = "aes-256-gcm"
				}
				check(changed, false)
			}

		})
	}
}

func TestUUIDPlaintextConfiguration(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	for _, protocol := range []string{"vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Security: "none", Listen: "127.0.0.1", Port: 8080, Server: "node.example.invalid", ServerPort: 80, Network: "ws", WebSocketPath: "/plain"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}}}
			check := func(n Node, want bool) {
				t.Helper()
				raw, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
				if err != nil {
					t.Fatal(err)
				}
				got, err := Parse(raw, machine)
				if (err == nil) != want {
					t.Fatalf("unexpected admission: %v", err)
				}
				if want && got.Nodes[0].Settings.UsesTLS() {
					t.Fatal("plaintext requires certificate")
				}
			}
			check(node, true)
			for _, mutate := range []func(*Node){func(n *Node) { n.Settings.ServerName = "node.example.invalid" }, func(n *Node) { n.Settings.CertificateRef = "main" }, func(n *Node) { n.Settings.Flow = "xtls-rprx-vision" }, func(n *Node) { n.Settings.Security = "invalid" }, func(n *Node) { n.Settings.Protocol = "trojan" }, func(n *Node) { n.Settings.Network = "tcp" }, func(n *Node) { n.Settings.WebSocketPath = "//invalid/path" }, func(n *Node) { n.RealityPrivateKey = "secret" }, func(n *Node) { n.IssuedCertificate = &IssuedCertificateBinding{} }} {
				changed := node
				mutate(&changed)
				check(changed, false)
			}
		})
	}
}
