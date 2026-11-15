package core

import (
	"net"
	"strings"
	"testing"
	"time"

	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/protocol/socks"
	"github.com/sagernet/sing/protocol/socks/socks5"
	"palsproxy/agent/internal/nodeconfig"
)

func TestSOCKSFleetAudienceLifecycle(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	id := "22222222-2222-4222-8222-222222222222"
	member := "33333333-3333-4333-8333-333333333333"
	reserve, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := reserve.Addr().String()
	port := uint16(reserve.Addr().(*net.TCPAddr).Port)
	reserve.Close()
	secure := false
	node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "socks", TLSEnabled: &secure, Listen: "127.0.0.1", Port: port, Server: "127.0.0.1", ServerPort: port}, Members: []nodeconfig.Member{{ID: member, Username: "opaque-socks-member", Password: strings.Repeat("a", 64)}}}
	fleet := NewFleet(machine, nil)
	defer fleet.Close()
	snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{node}}
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	associate := func() net.Conn {
		t.Helper()
		conn, err := net.DialTimeout("tcp", address, time.Second)
		if err != nil {
			t.Fatal(err)
		}
		_ = conn.SetDeadline(time.Now().Add(time.Second))
		_, err = socks.ClientHandshake5(conn, socks5.CommandUDPAssociate, M.ParseSocksaddr("0.0.0.0:0"), node.Members[0].Username, node.Members[0].Password)
		if err != nil {
			conn.Close()
			t.Fatal("fleet SOCKS authentication failed")
		}
		return conn
	}
	conn := associate()
	defer conn.Close()
	samples, err := fleet.Samples()
	if err != nil || len(samples[id].Members) != 1 || samples[id].Members[0].MemberID != member || len(fleet.AppliedCertificates()) != 0 {
		t.Fatal("incorrect fleet accounting or TLS metadata")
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
	if _, err := conn.Read(make([]byte, 1)); err == nil {
		t.Fatal("empty audience retained association")
	}
	snapshot.Revision = 3
	snapshot.Nodes[0] = node
	snapshot.Nodes[0].Revision = 3
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	restored := associate()
	restored.Close()
	snapshot.Revision = 4
	snapshot.Nodes[0].Revision = 4
	snapshot.Nodes[0].Members[0].Username = ""
	if err := fleet.Apply(snapshot); err == nil || fleet.State().CoreState != "failed" {
		t.Fatal("invalid account not fenced")
	}
}
