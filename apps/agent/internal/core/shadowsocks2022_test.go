package core

import (
	"encoding/base64"
	"net"
	"strconv"
	"strings"
	"testing"
)

func TestShadowsocks2022RuntimeReplacement(t *testing.T) {
	for _, size := range []int{16, 32} {
		key := func(value string) string {
			return base64.StdEncoding.EncodeToString([]byte(strings.Repeat(value, size)))
		}
		cipher := "2022-blake3-aes-128-gcm"
		if size == 32 {
			cipher = "2022-blake3-aes-256-gcm"
		}
		reservation, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		port := uint16(reservation.Addr().(*net.TCPAddr).Port)
		reservation.Close()
		input := Shadowsocks2022{Listen: "127.0.0.1", Port: port, Cipher: cipher, ServerKey: key("s"), Members: []Member{{ID: "alice", Password: key("a")}, {ID: "bob", Password: key("b")}}}
		runtime := &Runtime{}
		if err := runtime.ApplyShadowsocks2022(1, input); err != nil {
			t.Fatal(err)
		}
		first, err := runtime.Usage()
		if err != nil {
			t.Fatal(err)
		}
		input.Members = input.Members[:1]
		if err := runtime.ApplyShadowsocks2022(2, input); err != nil {
			t.Fatal(err)
		}
		second, err := runtime.Usage()
		if err != nil {
			t.Fatal(err)
		}
		if second.Epoch == first.Epoch || len(second.Members) != 1 || second.Members[0].MemberID != "alice" {
			t.Fatal("replacement retained old epoch or members")
		}
		if runtime.ApplyShadowsocks2022(1, input) == nil {
			t.Fatal("stale revision accepted")
		}
		input.Members = nil
		if runtime.ApplyShadowsocks2022(3, input) == nil {
			t.Fatal("empty audience accepted")
		}
		if _, err := runtime.Usage(); err == nil {
			t.Fatal("failed replacement exposed old usage")
		}
		listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))))
		if err != nil {
			t.Fatal("old listener retained", err)
		}
		listener.Close()
		runtime.Close()
	}
}
