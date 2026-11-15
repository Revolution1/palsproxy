package core

import (
	"bytes"
	"context"
	"crypto/rand"
	"io"
	"net"
	"testing"
	"time"

	"github.com/google/uuid"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"palsproxy/agent/internal/vlessencryption"
)

func TestVLESSEncryptionMembers(t *testing.T) {
	for _, auth := range [][]string{{"x25519"}, {"mlkem768"}, {"x25519", "mlkem768"}} {
		for _, mode := range []string{"native", "xorpub", "random"} {
			for _, rtt := range []string{"0rtt", "1rtt"} {
				t.Run(auth[0]+"/"+mode+"/"+rtt+"/"+string(rune('0'+len(auth))), func(t *testing.T) {
					keys := make([][]byte, len(auth))
					for i, a := range auth {
						n := 32
						if a == "mlkem768" {
							n = 64
						}
						keys[i] = make([]byte, n)
						if _, e := rand.Read(keys[i]); e != nil {
							t.Fatal(e)
						}
					}
					options := vlessencryption.Options{Authentications: auth, Mode: mode, RTT: rtt, ReuseSeconds: 600, ClientPadding: "100-35-80", ServerPadding: "100-35-40"}
					decryption, encryption, err := options.BuildPair(keys)
					if err != nil {
						t.Fatal(err)
					}
					reserved, err := net.Listen("tcp", "127.0.0.1:0")
					if err != nil {
						t.Fatal(err)
					}
					port := uint16(reserved.Addr().(*net.TCPAddr).Port)
					reserved.Close()
					alice, bob := Member{"alice", uuid.NewString()}, Member{"bob", uuid.NewString()}
					input := VLESS{TLSNode: TLSNode{Listen: "127.0.0.1", Port: port, DisableTLS: true, Members: []Member{alice, bob}}, Decryption: decryption}
					runtime := &Runtime{}
					if err = runtime.ApplyVLESS(1, input); err != nil {
						t.Fatal(err)
					}
					defer runtime.Close()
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
							go func() { defer c.Close(); c.SetDeadline(time.Now().Add(5 * time.Second)); io.Copy(c, c) }()
						}
					}()
					client := func(id, public string) *Instance {
						c, e := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": "vless", "settings": map[string]any{"vnext": []any{map[string]any{"address": "127.0.0.1", "port": port, "users": []any{map[string]any{"id": id, "encryption": public}}}}}, "streamSettings": map[string]any{"network": "tcp", "security": "none"}}}})
						if e != nil {
							t.Fatal("client setup failed")
						}
						return c
					}
					transfer := func(c *Instance) bool {
						ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
						defer cancel()
						conn, e := xray.Dial(ctx, c.Instance, xnet.TCPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(echo.Addr().(*net.TCPAddr).Port)))
						if e != nil {
							return false
						}
						defer conn.Close()
						conn.SetDeadline(time.Now().Add(2 * time.Second))
						payload := []byte("encrypted member payload")
						if _, e = conn.Write(payload); e != nil {
							return false
						}
						got := make([]byte, len(payload))
						_, e = io.ReadFull(conn, got)
						return e == nil && bytes.Equal(got, payload)
					}
					a, b := client(alice.Password, encryption), client(bob.Password, encryption)
					defer a.Close()
					defer b.Close()
					// Reuse the same client core so the second connection exercises session resumption.
					for _, c := range []*Instance{a, b, a, b} {
						if !transfer(c) {
							t.Fatal("member encrypted transfer failed")
						}
					}
					unknown := client(uuid.NewString(), encryption)
					if transfer(unknown) {
						t.Fatal("unknown member accepted")
					}
					unknown.Close()
					usage, err := runtime.Usage()
					if err != nil {
						t.Fatal(err)
					}
					if len(usage.Members) != 2 {
						t.Fatal("missing independent usage")
					}
					for _, member := range usage.Members {
						if (member.MemberID != alice.ID && member.MemberID != bob.ID) || member.UploadBytes < int64(2*len("encrypted member payload")) || member.DownloadBytes < int64(2*len("encrypted member payload")) {
							t.Fatal("encrypted payload was not accounted to its member")
						}
					}
					input.Members = []Member{alice}
					if err = runtime.ApplyVLESS(2, input); err != nil {
						t.Fatal(err)
					}
					// Reloading Xray invalidates 0-RTT tickets. One failed resume must reset the
					// mature client's ticket, and must never authenticate a removed member.
					if transfer(b) || transfer(b) {
						t.Fatal("revoked member accepted")
					}
					if !transfer(a) {
						if rtt != "0rtt" || !transfer(a) {
							t.Fatal("retained member could not establish a fresh handshake")
						}
					}
				})
			}
		}
	}
}
