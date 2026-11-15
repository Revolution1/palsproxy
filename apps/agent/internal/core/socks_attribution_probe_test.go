//go:build xray_socks_attribution_probe

// Diagnostic experiment for the pinned Xray adapter. Expected to expose missing UDP user counters.
package core

import (
	"context"
	"encoding/base64"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/features/stats"
	_ "github.com/xtls/xray-core/proxy/socks"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

func TestSocksUDPAttributionProbe(t *testing.T) {
	for _, cipher := range []string{"socks"} {
		t.Run(cipher, func(t *testing.T) {
			echo, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer echo.Close()
			go func() {
				buffer := make([]byte, 65535)
				for {
					n, addr, err := echo.ReadFrom(buffer)
					if err != nil {
						return
					}
					echo.WriteTo(buffer[:n], addr)
				}
			}()
			reservation, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reservation.Addr().(*net.TCPAddr).Port)
			reservation.Close()
			members := []Member{{"alice", strings.Repeat("a", 64)}, {"bob", strings.Repeat("b", 64)}}
			var server *Instance
			serverKey := ""
			wrongPassword := strings.Repeat("x", 64)
			_ = wrongPassword
			if strings.HasPrefix(cipher, "2022-") {
				size := 32
				if strings.Contains(cipher, "128") {
					size = 16
				}
				key := func(value string) string {
					return base64.StdEncoding.EncodeToString([]byte(strings.Repeat(value, size)))
				}
				serverKey = key("s")
				members[0].Password = key("a")
				members[1].Password = key("b")
				wrongPassword = key("x")
				server, err = StartShadowsocks2022(Shadowsocks2022{Listen: "127.0.0.1", Port: port, Cipher: cipher, ServerKey: serverKey, Members: members})
			} else {
				server, err = startNodeSettings("127.0.0.1", port, "socks", map[string]any{"auth": "password", "udp": true, "ip": "127.0.0.1", "userLevel": 0, "accounts": []any{map[string]any{"user": "alice", "pass": members[0].Password}, map[string]any{"user": "bob", "pass": members[1].Password}}}, map[string]any{"network": "tcp", "security": "none"})
			}
			if err != nil {
				t.Fatal(err)
			}
			defer server.Close()
			for i, password := range []string{members[0].Password, members[1].Password} {
				if serverKey != "" {
					password = serverKey + ":" + password
				}
				client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": "socks", "settings": map[string]any{"address": "127.0.0.1", "port": port, "user": members[i].ID, "pass": password}}}})
				if err != nil {
					t.Fatal(err)
				}
				ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				conn, err := xray.Dial(ctx, client.Instance, xnet.UDPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(echo.LocalAddr().(*net.UDPAddr).Port)))
				if err != nil {
					cancel()
					client.Close()
					t.Fatal(err)
				}
				stopTimeout := context.AfterFunc(ctx, func() { conn.Close() })
				conn.SetDeadline(time.Now().Add(2 * time.Second))
				payload := []byte(strings.Repeat("payload", 128*(i+1)))
				_, writeErr := conn.Write(payload)
				received := make([]byte, len(payload))
				_, readErr := io.ReadFull(conn, received)
				stopTimeout()
				conn.Close()
				cancel()
				client.Close()
				if i < 2 {
					if writeErr != nil || readErr != nil || string(received) != string(payload) {
						t.Fatal("member forwarding failed", writeErr, readErr)
					}
				} else if writeErr == nil && readErr == nil {
					t.Fatal("wrong password was accepted")
				}
			}
			manager := server.GetFeature(stats.ManagerType()).(stats.Manager)
			for _, member := range members {
				for _, direction := range []string{"uplink", "downlink"} {
					counter := manager.GetCounter("user>>>" + member.ID + ">>>traffic>>>" + direction)
					if counter == nil || counter.Value() < 896 {
						t.Fatal("missing member traffic", member.ID, direction)
					}
				}
			}
		})
	}
}
