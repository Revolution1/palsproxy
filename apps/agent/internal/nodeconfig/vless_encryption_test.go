package nodeconfig

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"palsproxy/agent/internal/vlessencryption"
)

func TestVLESSEncryptionPrivateBinding(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	options := vlessencryption.Options{Authentications: []string{"x25519", "mlkem768"}, Mode: "random", RTT: "1rtt", ReuseSeconds: 600}
	secret, public, err := options.BuildPair([][]byte{bytes.Repeat([]byte{17}, 32), bytes.Repeat([]byte{23}, 64)})
	if err != nil {
		t.Fatal(err)
	}
	node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, VlessEncryption: public, VlessDecryption: secret, Settings: Settings{Protocol: "vless", Security: "none", Listen: "127.0.0.1", Port: 443, Server: "node.example.invalid", ServerPort: 443, Encryption: &options}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: "44444444-4444-4444-8444-444444444444"}}}
	encode := func(n Node) []byte {
		raw, e := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{n}})
		if e != nil {
			t.Fatal(e)
		}
		return raw
	}
	if _, err = Parse(encode(node), machine); err != nil {
		t.Fatal("valid binding rejected")
	}
	for _, change := range []func(*Node){
		func(n *Node) { n.VlessDecryption = "" }, func(n *Node) { n.VlessEncryption = "" }, func(n *Node) { n.VlessEncryption = secret }, func(n *Node) { n.VlessDecryption = public },
		func(n *Node) { n.Settings.Encryption = nil }, func(n *Node) { n.Settings.Protocol = "vmess" },
		func(n *Node) { n.VlessEncryption = strings.Replace(public, "random", "native", 1) },
		func(n *Node) { n.VlessDecryption = strings.Replace(secret, "600s", "601s", 1) },
		func(n *Node) {
			n.VlessDecryption, _, _ = options.BuildPair([][]byte{bytes.Repeat([]byte{19}, 32), bytes.Repeat([]byte{23}, 64)})
		},
	} {
		invalid := node
		change(&invalid)
		_, err = Parse(encode(invalid), machine)
		if err == nil {
			t.Fatal("invalid encryption binding accepted")
		}
		if strings.Contains(err.Error(), secret) || strings.Contains(err.Error(), public) {
			t.Fatal("error disclosed configuration")
		}
	}
	for _, field := range []string{"encryption", "vless_encryption", "vless_decryption"} {
		var wire map[string]any
		json.Unmarshal(encode(node), &wire)
		entry := wire["nodes"].([]any)[0].(map[string]any)
		if field == "encryption" {
			entry["settings"].(map[string]any)[field] = nil
		} else {
			entry[field] = nil
		}
		raw, _ := json.Marshal(wire)
		if _, err = Parse(raw, machine); err == nil {
			t.Fatal("explicit null accepted")
		}
	}
}
