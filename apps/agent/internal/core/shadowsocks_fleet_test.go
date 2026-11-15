package core

import (
	"context"
	"fmt"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"io"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
	"time"
)

func TestShadowsocksFleetLifecycle(t *testing.T) {
	machine := "11111111-1111-4111-8111-111111111111"
	id := "22222222-2222-4222-8222-222222222222"
	alice := "33333333-3333-4333-8333-333333333333"
	bob := "44444444-4444-4444-8444-444444444444"
	reservation, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reservation.Addr().(*net.TCPAddr).Port)
	reservation.Close()
	node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "shadowsocks", Listen: "127.0.0.1", Port: port, Server: "node.example.invalid", ServerPort: port, Cipher: "aes-256-gcm"}, Members: []nodeconfig.Member{{ID: alice, Password: strings.Repeat("a", 64)}, {ID: bob, Password: strings.Repeat("b", 64)}}}
	fleet := NewFleet(machine, nil)
	defer fleet.Close()
	apply := func(revision uint64, nodes []nodeconfig.Node) {
		t.Helper()
		if err := fleet.Apply(nodeconfig.Snapshot{MachineID: machine, Revision: revision, Nodes: nodes}); err != nil {
			t.Fatal(err)
		}
	}
	sample := func() Usage {
		t.Helper()
		samples, err := fleet.Samples()
		if err != nil {
			t.Fatal(err)
		}
		return samples[id]
	}
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			c, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); c.SetDeadline(time.Now().Add(5 * time.Second)); io.Copy(c, c) }()
		}
	}()
	destination := xnet.TCPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(echo.Addr().(*net.TCPAddr).Port))
	open := func(password string) (net.Conn, func()) {
		t.Helper()
		client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": "shadowsocks", "settings": map[string]any{"servers": []any{map[string]any{"address": "127.0.0.1", "port": port, "method": "aes-256-gcm", "password": password}}}}}})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		conn, err := xray.Dial(ctx, client.Instance, destination)
		if err != nil {
			cancel()
			client.Close()
			t.Fatal(err)
		}
		return conn, func() { conn.Close(); cancel(); client.Close() }
	}
	exchange := func(conn net.Conn) bool {
		conn.SetDeadline(time.Now().Add(time.Second))
		payload := []byte("member lifecycle forwarding")
		if _, err := conn.Write(payload); err != nil {
			return false
		}
		received := make([]byte, len(payload))
		_, err := io.ReadFull(conn, received)
		return err == nil && string(received) == string(payload)
	}
	check := func(password string, want bool) {
		t.Helper()
		conn, close := open(password)
		defer close()
		if exchange(conn) != want {
			t.Fatalf("unexpected forwarding result, expected %v", want)
		}
	}
	apply(1, []nodeconfig.Node{node})
	check(strings.Repeat("a", 64), true)
	oldBob, closeBob := open(strings.Repeat("b", 64))
	defer closeBob()
	if !exchange(oldBob) {
		t.Fatal("initial Bob connection failed")
	}
	first := sample()
	if first.Epoch == "" || len(first.Members) != 2 || len(fleet.AppliedCertificates()) != 0 {
		t.Fatal("SS needs independent member accounting without certificates")
	}
	apply(1, []nodeconfig.Node{node})
	if sample().Epoch != first.Epoch {
		t.Fatal("replay restarted core")
	}
	node.Revision = 2
	node.Members = node.Members[:1]
	apply(2, []nodeconfig.Node{node})
	if exchange(oldBob) {
		t.Fatal("revoked existing connection still forwarded")
	}
	check(strings.Repeat("b", 64), false)
	check(strings.Repeat("a", 64), true)
	revoked := sample()
	if revoked.Epoch == first.Epoch || revoked.Revision != 2 || len(revoked.Members) != 1 || revoked.Members[0].MemberID != alice {
		t.Fatal("revocation did not replace member set and counter epoch")
	}
	apply(3, []nodeconfig.Node{})
	if fleet.State().CoreState != "stopped" {
		t.Fatal("pause did not stop listener")
	}
	if conn, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port))); err == nil {
		conn.Close()
		t.Fatal("paused listener remains open")
	}
	apply(4, []nodeconfig.Node{node})
	check(strings.Repeat("a", 64), true)
	check(strings.Repeat("b", 64), false)
	if sample().Epoch == revoked.Epoch {
		t.Fatal("resume reused old epoch")
	}
	fleet.Close()
	fleet = NewFleet(machine, nil)
	defer fleet.Close()
	apply(4, []nodeconfig.Node{node})
	if sample().Revision != 2 {
		t.Fatal("restart lost node revision")
	}
	node.Revision = 5
	node.Settings.CertificateRef = "main"
	if fleet.Apply(nodeconfig.Snapshot{MachineID: machine, Revision: 5, Nodes: []nodeconfig.Node{node}}) == nil {
		t.Fatal("SS accepted TLS configuration")
	}
	check(strings.Repeat("a", 64), false)
	if fleet.State().CoreState != "failed" {
		t.Fatal("invalid configuration restored previous listener")
	}
}
