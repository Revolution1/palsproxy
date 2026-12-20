package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestQUICConfigurationBoundaries(t *testing.T) {
	const machine = "11111111-1111-4111-8111-111111111111"
	for _, protocol := range []string{"hysteria", "hysteria2", "tuic"} {
		t.Run(protocol, func(t *testing.T) {
			node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main", SendBPS: 12500000, ReceiveBPS: 12500000}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: strings.Repeat("a", 64)}}}
			if protocol == "tuic" {
				node.Members[0].UUID = "44444444-4444-4444-8444-444444444444"
			}
			check := func(n Node, want bool) {
				t.Helper()
				raw, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
				if err != nil {
					t.Fatal(err)
				}
				_, err = Parse(raw, machine)
				if (err == nil) != want {
					t.Fatalf("unexpected acceptance for %s: %v", protocol, err)
				}
			}
			if protocol == "tuic" {
				node.Settings.SendBPS = 0
				node.Settings.ReceiveBPS = 0
			}
			check(node, true)
			if !node.Settings.UsesTLS() || !node.Settings.UsesQUIC() {
				t.Fatal("transport not recognized")
			}
			mutations := []func(*Node){
				func(n *Node) { n.Settings.Network = "tcp" },
				func(n *Node) { n.Settings.WebSocketPath = "/proxy" },
				func(n *Node) { n.Settings.CertificateRef = "" },
				func(n *Node) { n.Members[0].Password = "" },
				func(n *Node) { n.Members[0].UUID = n.Members[0].ID },
			}
			if protocol == "tuic" {
				mutations = append(mutations, func(n *Node) { n.Members[0].UUID = "" }, func(n *Node) { n.Settings.SendBPS = 1 }, func(n *Node) { n.Settings.CongestionControl = "invalid" }, func(n *Node) { n.Settings.UDPRelayMode = "invalid" }, func(n *Node) { n.Settings.ALPN = []string{"h3", "h3"} }, func(n *Node) { n.Settings.ALPN = []string{"bad\nprotocol"} }, func(n *Node) { n.Settings.ALPN = []string{strings.Repeat("a", 256)} })
			} else {
				mutations = append(mutations, func(n *Node) { n.Settings.SendBPS = 1<<50 + 1 }, func(n *Node) { n.Settings.SalamanderPassword = strings.Repeat("s", 513) }, func(n *Node) { n.Settings.CongestionControl = "bbr" }, func(n *Node) { n.Settings.UDPRelayMode = "native" }, func(n *Node) { n.Settings.ALPN = []string{"h3"} })
			}
			for _, mutate := range mutations {
				changed := node
				changed.Members = append([]Member(nil), node.Members...)
				mutate(&changed)
				check(changed, false)
			}
			node.Members = []Member{}
			check(node, true) // Fleet removes listeners when the last member leaves.
		})
	}
}

func TestHysteriaObfuscationPrivateKeyBinding(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	secure := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, ObfsPassword: strings.Repeat("a", 64), Settings: Settings{Protocol: "hysteria2", Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main", ObfsEnabled: true}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: strings.Repeat("b", 64)}}}
	check := func(n Node, valid bool) {
		t.Helper()
		data, _ := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		_, err := Parse(data, machine)
		if (err == nil) != valid {
			t.Fatal("obfuscation binding validation", valid, err)
		}
	}
	check(secure, true)
	for _, mutate := range []func(*Node){func(n *Node) { n.ObfsPassword = "" }, func(n *Node) { n.Settings.ObfsEnabled = false }, func(n *Node) { n.Settings.SalamanderPassword = "ambiguous" }, func(n *Node) { n.Settings.Protocol = "tuic" }} {
		n := secure
		mutate(&n)
		check(n, false)
	}
	legacy := secure
	legacy.ObfsPassword = ""
	legacy.Settings.ObfsEnabled = false
	legacy.Settings.SalamanderPassword = "legacy-obfs"
	check(legacy, true)
}
