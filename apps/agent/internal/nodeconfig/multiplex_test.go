package nodeconfig

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMultiplexSnapshotBoundaries(t *testing.T) {
	const machine = "11111111-1111-4111-8111-111111111111"
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			secret := strings.Repeat("a", 64)
			if protocol != "trojan" {
				secret = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
			}
			node := Node{ID: "22222222-2222-4222-8222-222222222222", MachineID: machine, Revision: 1, Settings: Settings{Protocol: protocol, Listen: "127.0.0.1", Port: 8443, Server: "node.example.invalid", ServerPort: 443, ServerName: "node.example.invalid", CertificateRef: "main"}, Members: []Member{{ID: "33333333-3333-4333-8333-333333333333", Password: secret}}}
			encoded, err := json.Marshal(Snapshot{MachineID: machine, Revision: 1, Nodes: []Node{node}})
			if err != nil {
				t.Fatal(err)
			}
			inject := func(value string) []byte {
				return []byte(strings.Replace(string(encoded), `"certificate_ref":"main"`, `"certificate_ref":"main","multiplex":`+value, 1))
			}
			for _, option := range []string{`{}`, `{"protocol":"yamux","max_connections":1,"padding":true}`, `{"protocol":"smux"}`, `{"protocol":"h2mux","brutal":{"up_mbps":10,"down_mbps":20}}`} {
				parsed, err := Parse(inject(option), machine)
				if err != nil || parsed.Nodes[0].Settings.Multiplex == nil {
					t.Fatalf("valid multiplex rejected: %v", err)
				}
			}
			for _, option := range []string{`null`, `false`, `{"enabled":false}`, `{"protocol":"unknown"}`, `{"protocol":null}`, `{"max_connections":33}`, `{"max_connections":-1}`, `{"max_connections":1.5}`, `{"padding":null}`, `{"brutal":null}`, `{"brutal":{}}`, `{"brutal":{"up_mbps":1,"down_mbps":0}}`, `{"brutal":{"up_mbps":1,"down_mbps":null}}`, `{"brutal":{"up_mbps":1,"down_mbps":2,"unknown":true}}`} {
				if _, err := Parse(inject(option), machine); err == nil {
					t.Fatalf("invalid multiplex accepted: %s", option)
				}
			}
			other := strings.Replace(string(inject(`{}`)), `"protocol":"`+protocol+`"`, `"protocol":"anytls"`, 1)
			if _, err := Parse([]byte(other), machine); err == nil {
				t.Fatal("accepted multiplex on unsupported protocol")
			}
		})
	}
}
