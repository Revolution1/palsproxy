package core

import (
	"encoding/base64"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
)

func TestShadowsocks2022FleetPrivateKeys(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	id := "22222222-2222-4222-8222-222222222222"
	member := "33333333-3333-4333-8333-333333333333"
	key := func(s string) string { return base64.StdEncoding.EncodeToString([]byte(strings.Repeat(s, 16))) }
	reserve, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reserve.Addr().(*net.TCPAddr).Port)
	reserve.Close()
	node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, ServerKey: key("s"), Settings: nodeconfig.Settings{Protocol: "shadowsocks", Cipher: "2022-blake3-aes-128-gcm", Listen: "127.0.0.1", Port: port, Server: "example.invalid", ServerPort: port}, Members: []nodeconfig.Member{{ID: member, Password: key("m")}}}
	fleet := NewFleet(machine, nil)
	defer fleet.Close()
	snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{node}}
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	usage, err := fleet.Samples()
	if err != nil {
		t.Fatal(err)
	}
	if len(usage[id].Members) != 1 || usage[id].Members[0].MemberID != member || len(fleet.AppliedCertificates()) != 0 {
		t.Fatal("wrong member or TLS projection")
	}
	snapshot.Revision = 2
	snapshot.Nodes[0].Revision = 2
	snapshot.Nodes[0].Members = []nodeconfig.Member{}
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	if fleet.State().CoreState != "stopped" {
		t.Fatal("empty audience retained listener")
	}
	snapshot.Revision = 3
	snapshot.Nodes[0] = node
	snapshot.Nodes[0].Revision = 3
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	snapshot.Revision = 4
	snapshot.Nodes[0].Revision = 4
	snapshot.Nodes[0].ServerKey = "bad"
	if err := fleet.Apply(snapshot); err == nil {
		t.Fatal("invalid private key accepted")
	}
	if fleet.State().CoreState != "failed" {
		t.Fatal("invalid snapshot not fenced")
	}
}
