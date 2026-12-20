package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestProxyConfigurationAccountsAndTLS(t *testing.T) {
	for _, protocol := range []string{"http", "socks"} {
		t.Run(protocol, func(t *testing.T) { testProxyConfiguration(t, protocol) })
	}
}

func testProxyConfiguration(t *testing.T, protocol string) {
	machine := "11111111-1111-4111-8111-111111111111"
	tls := false
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, TLSEnabled: &tls, Listen: "127.0.0.1", Port: 8080, Server: "node.example.invalid", ServerPort: 8080}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Username: "opaque-http-account", Password: strings.Repeat("a", 64)}}}
	check := func(n Node, want bool) {
		t.Helper()
		raw, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		if err != nil {
			t.Fatal(err)
		}
		_, err = Parse(raw, machine)
		if (err == nil) != want {
			t.Fatalf("unexpected parse acceptance: %v", err)
		}
	}
	check(node, true)
	for _, mutate := range []func(*Node){func(n *Node) { n.Settings.TLSEnabled = nil }, func(n *Node) { n.Settings.ServerName = "node.example.invalid" }, func(n *Node) { n.Settings.Network = "ws" }, func(n *Node) { n.Members[0].Username = n.Members[0].ID }, func(n *Node) { n.Members[0].Username = "" }} {
		changed := node
		changed.Members = append([]Member(nil), node.Members...)
		mutate(&changed)
		check(changed, false)
	}
	tls = true
	check(node, false)
	node.Settings.ServerName = "node.example.invalid"
	node.Settings.CertificateRef = "main"
	check(node, true)
	if !node.Settings.UsesTLS() {
		t.Fatal("TLS not recognized")
	}
}
