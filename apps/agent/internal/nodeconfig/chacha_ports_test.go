package nodeconfig

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func TestChaChaPrivatePortOffsets(t *testing.T) {
	const machine = "11111111-1111-4111-8111-111111111111"
	zero, one := uint16(0), uint16(1)
	key := func(char string) string { return base64.StdEncoding.EncodeToString([]byte(strings.Repeat(char, 32))) }
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: "shadowsocks", Cipher: "2022-blake3-chacha20-poly1305", Listen: "127.0.0.1", Port: 30000, ListenPortEnd: 30001, Server: "node.invalid", ServerPort: 40000, ServerPortEnd: 40001}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: key("a"), PortOffset: &zero}, {ID: "44444444-4444-4444-8444-444444444444", Password: key("b"), PortOffset: &one}}}
	encode := func(n Node) []byte {
		t.Helper()
		raw, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	if _, err := Parse(encode(node), machine); err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*Node){
		"server key":       func(n *Node) { n.ServerKey = key("s") },
		"missing offset":   func(n *Node) { n.Members[0].PortOffset = nil },
		"duplicate offset": func(n *Node) { n.Members[1].PortOffset = &zero },
		"outside offset":   func(n *Node) { outside := uint16(2); n.Members[1].PortOffset = &outside },
		"wrong key":        func(n *Node) { n.Members[0].Password = key("a")[:42] },
		"mismatched range": func(n *Node) { n.Settings.ServerPortEnd = 40002 },
		"large range":      func(n *Node) { n.Settings.ListenPortEnd = 30064; n.Settings.ServerPortEnd = 40064 },
		"reverse range":    func(n *Node) { n.Settings.ListenPortEnd = 29999 },
		"AES offsets": func(n *Node) {
			n.Settings.Cipher = "2022-blake3-aes-256-gcm"
			n.ServerKey = key("s")
			n.Settings.ListenPortEnd = 0
			n.Settings.ServerPortEnd = 0
		},
		"ordinary offsets": func(n *Node) {
			n.Settings.Cipher = "aes-128-gcm"
			n.Settings.ListenPortEnd = 0
			n.Settings.ServerPortEnd = 0
			n.Members[0].Password = strings.Repeat("a", 64)
			n.Members[1].Password = strings.Repeat("b", 64)
		},
	} {
		t.Run(name, func(t *testing.T) {
			copy := node
			copy.Members = append([]Member(nil), node.Members...)
			mutate(&copy)
			if _, err := Parse(encode(copy), machine); err == nil {
				t.Fatal("invalid private assignment accepted")
			}
		})
	}
	for _, invalid := range []string{"null", "-1", "65536", "0.5"} {
		raw := strings.Replace(string(encode(node)), `"port_offset":0`, `"port_offset":`+invalid, 1)
		if _, err := Parse([]byte(raw), machine); err == nil {
			t.Fatal("invalid raw offset accepted", invalid)
		}
	}
}
