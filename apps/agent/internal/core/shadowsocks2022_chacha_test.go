package core

import (
	"bytes"
	"context"
	"encoding/base64"
	"github.com/sagernet/sing-shadowsocks/shadowaead_2022"
	M "github.com/sagernet/sing/common/metadata"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"io"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func chachaTestMember(id, key string, port uint16) Shadowsocks2022PortMember {
	return Shadowsocks2022PortMember{Member: Member{ID: id, Password: base64.StdEncoding.EncodeToString([]byte(strings.Repeat(key, 32)))}, Port: port}
}
func chachaTestClient(t *testing.T, member Shadowsocks2022PortMember) *Instance {
	t.Helper()
	client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": "shadowsocks", "settings": map[string]any{"servers": []any{map[string]any{"address": "127.0.0.1", "port": member.Port, "method": "2022-blake3-chacha20-poly1305", "password": member.Password}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	return client
}
func TestShadowsocks2022ChaChaIndependentPortMembers(t *testing.T) {
	port := freeMieruTestPortRange(t, "tcp")
	alice, bob := chachaTestMember("alice", "a", port), chachaTestMember("bob", "b", port+1)
	input := Shadowsocks2022ChaCha{Listen: "127.0.0.1", Port: port, PortEnd: port + 1, Members: []Shadowsocks2022PortMember{alice, bob}}
	runtime := &Runtime{}
	defer runtime.Close()
	if err := runtime.ApplyShadowsocks2022ChaCha(1, input); err != nil {
		t.Fatal(err)
	}
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	var reached atomic.Int32
	go func() {
		for {
			c, e := echo.Accept()
			if e != nil {
				return
			}
			reached.Add(1)
			go func() { defer c.Close(); io.Copy(c, c) }()
		}
	}()
	packetEcho, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer packetEcho.Close()
	go func() {
		data := make([]byte, 65535)
		for {
			n, peer, e := packetEcho.ReadFrom(data)
			if e != nil {
				return
			}
			packetEcho.WriteTo(data[:n], peer)
		}
	}()
	open := func(member Shadowsocks2022PortMember, valid bool) net.Conn {
		t.Helper()
		raw, e := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(member.Port))), time.Second)
		if e != nil {
			if valid {
				t.Fatal(e)
			}
			return nil
		}
		method, e := shadowaead_2022.NewWithPassword("2022-blake3-chacha20-poly1305", member.Password, nil)
		if e != nil {
			raw.Close()
			t.Fatal(e)
		}
		conn := method.DialEarlyConn(raw, M.SocksaddrFromNet(echo.Addr()))
		t.Cleanup(func() { conn.Close() })
		conn.SetDeadline(time.Now().Add(time.Second))
		_, writeErr := conn.Write([]byte("alive"))
		reply := make([]byte, 5)
		_, readErr := io.ReadFull(conn, reply)
		if valid && (writeErr != nil || readErr != nil || string(reply) != "alive") {
			t.Fatal("member TCP failed", writeErr, readErr)
		}
		if !valid && writeErr == nil && readErr == nil {
			t.Fatal("cross-port key authenticated")
		}
		if valid {
			conn.SetDeadline(time.Time{})
		}
		return conn
	}
	held := open(alice, true)
	other := open(bob, true)
	defer other.Close()
	before := reached.Load()
	cross := alice
	cross.Port = bob.Port
	open(cross, false)
	cross = bob
	cross.Port = alice.Port
	open(cross, false)
	if reached.Load() != before {
		t.Fatal("wrong port/key reached target")
	}
	payload := bytes.Repeat([]byte{7}, 8192)
	for _, member := range []Shadowsocks2022PortMember{alice, bob} {
		client := chachaTestClient(t, member)
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		packet, e := xray.Dial(ctx, client.Instance, xnet.UDPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(packetEcho.LocalAddr().(*net.UDPAddr).Port)))
		if e != nil {
			cancel()
			t.Fatal(e)
		}
		stopTimeout := context.AfterFunc(ctx, func() { packet.Close() })
		packet.SetDeadline(time.Now().Add(2 * time.Second))
		_, e = packet.Write(payload)
		if e != nil {
			packet.Close()
			cancel()
			t.Fatal(e)
		}
		reply := make([]byte, 9000)
		n, e := packet.Read(reply)
		stopTimeout()
		packet.Close()
		cancel()
		if e != nil || !bytes.Equal(reply[:n], payload) {
			t.Fatal("member UDP failed", e)
		}
	}
	if _, err = held.Write([]byte("alive")); err != nil {
		t.Fatal("stream closed before revocation", err)
	}
	alive := make([]byte, 5)
	if _, err = io.ReadFull(held, alive); err != nil || string(alive) != "alive" {
		t.Fatal("stream unavailable before revocation", err)
	}
	first, err := runtime.Usage()
	if err != nil {
		t.Fatal(err)
	}
	for _, member := range first.Members {
		expected := int64(5 + len(payload))
		if member.MemberID == "alice" {
			expected += 5
		}
		if member.UploadBytes != expected || member.DownloadBytes != expected {
			t.Fatal("incorrect isolated payload counters", member)
		}
	}
	zero, one := uint16(0), uint16(1)
	ids := []nodeconfig.Member{{ID: alice.ID, Password: alice.Password, PortOffset: &zero}, {ID: bob.ID, Password: bob.Password, PortOffset: &one}}
	if err = runtime.changeAccess(2, ids, ids[1:], nil); err != nil {
		t.Fatal(err)
	}
	revoked := make(chan error, 1)
	go func() { _, e := held.Read(make([]byte, 1)); revoked <- e }()
	select {
	case e := <-revoked:
		if e == nil {
			t.Fatal("revoked stream stayed open")
		}
	case <-time.After(time.Second):
		t.Fatal("revocation did not terminate held connection promptly")
	}
	other.SetDeadline(time.Now().Add(3 * time.Second))
	if _, err = other.Write([]byte("alive")); err != nil {
		t.Fatal("unrelated stream closed", err)
	}
	if _, err = io.ReadFull(other, alive); err != nil {
		t.Fatal(err)
	}
	open(alice, false)
	open(bob, true)
	after, err := runtime.Usage()
	if err != nil || after.Epoch == first.Epoch || len(after.Members) != 1 || after.Members[0].MemberID != "bob" {
		t.Fatal("replacement identity/epoch failed", err)
	}
	if err = runtime.changeAccess(3, ids[1:], ids, nil); err != nil {
		t.Fatal(err)
	}
	open(alice, true)
	runtime.Close()
	for _, p := range []uint16{port, port + 1} {
		address := net.JoinHostPort("127.0.0.1", strconv.Itoa(int(p)))
		tcp, e := net.Listen("tcp", address)
		if e != nil {
			t.Fatal("TCP listener leaked", e)
		}
		tcp.Close()
		udp, e := net.ListenPacket("udp", address)
		if e != nil {
			t.Fatal("UDP listener leaked", e)
		}
		udp.Close()
	}
}

func TestShadowsocks2022ChaChaRangeValidationAndRollback(t *testing.T) {
	port := freeMieruTestPortRange(t, "tcp")
	alice, bob := chachaTestMember("alice", "a", port), chachaTestMember("bob", "b", port+1)
	base := Shadowsocks2022ChaCha{Listen: "127.0.0.1", Port: port, PortEnd: port + 1, Members: []Shadowsocks2022PortMember{alice, bob}}
	for name, mutate := range map[string]func(*Shadowsocks2022ChaCha){
		"empty":              func(v *Shadowsocks2022ChaCha) { v.Members = nil },
		"too many":           func(v *Shadowsocks2022ChaCha) { v.Members = append(v.Members, chachaTestMember("carol", "c", port)) },
		"duplicate port":     func(v *Shadowsocks2022ChaCha) { v.Members[1].Port = port },
		"out of range":       func(v *Shadowsocks2022ChaCha) { v.Members[1].Port = port + 2 },
		"duplicate identity": func(v *Shadowsocks2022ChaCha) { v.Members[1].ID = "alice" },
		"duplicate key":      func(v *Shadowsocks2022ChaCha) { v.Members[1].Password = alice.Password },
		"invalid key":        func(v *Shadowsocks2022ChaCha) { v.Members[1].Password = "not-a-key" },
		"invalid address":    func(v *Shadowsocks2022ChaCha) { v.Listen = "remote.invalid" },
		"unbounded range":    func(v *Shadowsocks2022ChaCha) { v.Port = 1; v.PortEnd = 65 },
		"reverse range":      func(v *Shadowsocks2022ChaCha) { v.PortEnd = port - 1 },
	} {
		t.Run(name, func(t *testing.T) {
			value := base
			value.Members = append([]Shadowsocks2022PortMember(nil), base.Members...)
			mutate(&value)
			instance, err := StartShadowsocks2022ChaCha(value)
			if err == nil {
				instance.Close()
				t.Fatal("invalid configuration accepted")
			}
		})
	}
	for _, network := range []string{"tcp", "udp"} {
		t.Run("rollback-"+network, func(t *testing.T) {
			var blocked io.Closer
			var err error
			address := net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port+1)))
			if network == "tcp" {
				blocked, err = net.Listen("tcp", address)
			} else {
				blocked, err = net.ListenPacket("udp", address)
			}
			if err != nil {
				t.Fatal(err)
			}
			instance, err := StartShadowsocks2022ChaCha(base)
			if err == nil {
				instance.Close()
				blocked.Close()
				t.Fatal("partly bound range accepted")
			}
			blocked.Close()
			for _, p := range []uint16{port, port + 1} {
				address = net.JoinHostPort("127.0.0.1", strconv.Itoa(int(p)))
				tcp, e := net.Listen("tcp", address)
				if e != nil {
					t.Fatal("TCP remained bound after failed startup", e)
				}
				tcp.Close()
				udp, e := net.ListenPacket("udp", address)
				if e != nil {
					t.Fatal("UDP remained bound after failed startup", e)
				}
				udp.Close()
			}
		})
	}
}

func TestShadowsocks2022ChaChaFleetOffsets(t *testing.T) {
	const machine = "11111111-1111-4111-8111-111111111111"
	const id = "22222222-2222-4222-8222-222222222222"
	zero, one := uint16(0), uint16(1)
	port := freeMieruTestPortRange(t, "tcp")
	alice, bob := chachaTestMember("33333333-3333-4333-8333-333333333333", "a", port), chachaTestMember("44444444-4444-4444-8444-444444444444", "b", port+1)
	node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "shadowsocks", Cipher: "2022-blake3-chacha20-poly1305", Listen: "127.0.0.1", Port: port, ListenPortEnd: port + 1, Server: "node.invalid", ServerPort: 40000, ServerPortEnd: 40001}, Members: []nodeconfig.Member{{ID: alice.ID, Password: alice.Password, PortOffset: &zero}, {ID: bob.ID, Password: bob.Password, PortOffset: &one}}}
	fleet := NewFleet(machine, nil)
	defer fleet.Close()
	snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{node}}
	if err := fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	samples, err := fleet.Samples()
	if err != nil || len(samples[id].Members) != 2 || len(fleet.AppliedCertificates()) != 0 {
		t.Fatal("incorrect fleet identity or TLS state", err)
	}
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			c, e := echo.Accept()
			if e != nil {
				return
			}
			go func() { defer c.Close(); io.Copy(c, c) }()
		}
	}()
	exchange := func() {
		t.Helper()
		raw, e := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(bob.Port))), time.Second)
		if e != nil {
			t.Fatal(e)
		}
		defer raw.Close()
		raw.SetDeadline(time.Now().Add(time.Second))
		method, e := shadowaead_2022.NewWithPassword("2022-blake3-chacha20-poly1305", bob.Password, nil)
		if e != nil {
			t.Fatal(e)
		}
		conn := method.DialEarlyConn(raw, M.SocksaddrFromNet(echo.Addr()))
		defer conn.Close()
		if _, e = conn.Write([]byte("alive")); e != nil {
			t.Fatal(e)
		}
		reply := make([]byte, 5)
		if _, e = io.ReadFull(conn, reply); e != nil || string(reply) != "alive" {
			t.Fatal("assigned endpoint failed", e)
		}
	}
	exchange()
	snapshot.Revision = 2
	snapshot.Nodes[0].Revision = 2
	snapshot.Nodes[0].Members = snapshot.Nodes[0].Members[1:]
	if err = fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	exchange()
	after, err := fleet.Samples()
	if err != nil || len(after[id].Members) != 1 || after[id].Members[0].MemberID != bob.ID || after[id].Epoch == samples[id].Epoch {
		t.Fatal("retained port identity or epoch changed incorrectly", err)
	}
	snapshot.Revision = 3
	snapshot.Nodes[0].Revision = 3
	snapshot.Nodes[0].Members = []nodeconfig.Member{}
	if err = fleet.Apply(snapshot); err != nil {
		t.Fatal(err)
	}
	if fleet.State().CoreState != "stopped" {
		t.Fatal("empty audience retained listeners")
	}
	for _, p := range []uint16{port, port + 1} {
		address := net.JoinHostPort("127.0.0.1", strconv.Itoa(int(p)))
		tcp, e := net.Listen("tcp", address)
		if e != nil {
			t.Fatal(e)
		}
		tcp.Close()
		udp, e := net.ListenPacket("udp", address)
		if e != nil {
			t.Fatal(e)
		}
		udp.Close()
	}
}
