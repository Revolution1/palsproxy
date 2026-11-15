package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNaivePrivateConfiguration(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: "naive", Listen: "127.0.0.1", Port: 8443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Username: "opaque-naive-account", Password: strings.Repeat("a", 64)}}}
	check := func(value Node, want bool) {
		t.Helper()
		data, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{value}})
		if err != nil {
			t.Fatal(err)
		}
		_, err = Parse(data, machine)
		if (err == nil) != want {
			t.Fatalf("unexpected Naive configuration acceptance: %v", err)
		}
	}
	check(node, true)
	quicNode := node
	quicNode.Settings.QUIC = true
	check(quicNode, true)
	quicNode.Settings.Protocol = "trojan"
	check(quicNode, false)
	uotNode := node
	uotNode.Settings.UDPOverTCP = true
	check(uotNode, true)
	uotNode.Settings.Protocol = "trojan"
	check(uotNode, false)
	if !node.Settings.UsesTLS() || !node.Settings.UsesNamedAccounts() {
		t.Fatal("Naive requires named accounts and TLS")
	}
	for _, change := range []func(*Node){
		func(n *Node) { n.Settings.CertificateRef = "" },
		func(n *Node) { n.Settings.CertificateRef = "../key.pem" },
		func(n *Node) { n.Settings.ServerName = "" },
		func(n *Node) { n.Settings.Network = "ws" },
		func(n *Node) { n.Settings.Network = "tcp" },
		func(n *Node) { n.Settings.Transport = "udp" },
		func(n *Node) { value := false; n.Settings.TLSEnabled = &value },
		func(n *Node) { n.Settings.Cipher = "aes-128-gcm" },
		func(n *Node) { n.Settings.Flow = "xtls-rprx-vision" },
		func(n *Node) { n.Settings.PaddingScheme = []string{"stop=2"} },
		func(n *Node) { n.Members[0].Username = n.Members[0].ID },
		func(n *Node) { n.Members[0].Username = "" },
		func(n *Node) { n.Members[0].Password = "short" },
		func(n *Node) { n.Members = append(n.Members, n.Members[0]) },
	} {
		value := node
		value.Members = append([]Member(nil), node.Members...)
		change(&value)
		check(value, false)
	}
	node.Members = []Member{}
	check(node, true)
}
