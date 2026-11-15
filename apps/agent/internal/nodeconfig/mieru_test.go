package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMieruPrivateConfiguration(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: "mieru", Transport: "tcp", Listen: "127.0.0.1", Port: 8080, Server: "node.example.invalid", ServerPort: 8080}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Username: "opaque-mieru-account", Password: strings.Repeat("a", 64)}}}
	check := func(value Node, want bool) {
		t.Helper()
		data, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{value}})
		if err != nil {
			t.Fatal(err)
		}
		_, err = Parse(data, machine)
		if (err == nil) != want {
			t.Fatalf("unexpected configuration acceptance: %v", err)
		}
	}
	for _, transport := range []string{"tcp", "udp"} {
		value := node
		value.Settings.Transport = transport
		check(value, true)
	}
	rangeNode := node
	rangeNode.Settings.ListenPortEnd = 8081
	rangeNode.Settings.ServerPortEnd = 8081
	check(rangeNode, true)
	rangeNode.Settings.ServerPortEnd = 8082
	check(rangeNode, false)
	rangeNode.Settings.ServerPortEnd = 8144
	rangeNode.Settings.ListenPortEnd = 8144
	check(rangeNode, false)
	if node.Settings.UsesTLS() || !node.Settings.UsesNamedAccounts() {
		t.Fatal("incorrect Mieru transport classification")
	}
	for _, change := range []func(*Node){
		func(n *Node) { n.Settings.Transport = "" },
		func(n *Node) { n.Settings.Transport = "ws" },
		func(n *Node) {
			n.Settings.Protocol = "shadowsocks"
			n.Settings.Cipher = "aes-128-gcm"
			n.Members[0].Username = ""
		},
		func(n *Node) { n.Settings.Network = "tcp" },
		func(n *Node) { n.Settings.ServerName = "example.invalid" },
		func(n *Node) { n.Settings.CertificateRef = "main" },
		func(n *Node) { value := false; n.Settings.TLSEnabled = &value },
		func(n *Node) { n.Settings.Cipher = "aes-128-gcm" },
		func(n *Node) { n.Settings.Flow = "xtls-rprx-vision" },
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
