package core

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
)

func TestRealityMembers(t *testing.T) {
	target := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	target.EnableHTTP2 = true
	target.TLS = &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519}}
	target.StartTLS()
	t.Cleanup(target.Close)
	private, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	public := base64.RawURLEncoding.EncodeToString(private.PublicKey().Bytes())
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { echo.Close() })
	go func() {
		for {
			conn, err := echo.Accept()
			if err != nil {
				return
			}
			go func() { defer conn.Close(); conn.SetDeadline(time.Now().Add(5 * time.Second)); io.Copy(conn, conn) }()
		}
	}()
	for _, variant := range []struct{ protocol, flow string }{{"vless", "xtls-rprx-vision"}, {"vless", ""}, {"trojan", ""}} {
		protocol, flow := variant.protocol, variant.flow
		t.Run(protocol+"/flow="+flow, func(t *testing.T) {
			reservation, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reservation.Addr().(*net.TCPAddr).Port)
			reservation.Close()
			members := []Member{{ID: uuid.NewString(), Password: uuid.NewString()}, {ID: uuid.NewString(), Password: uuid.NewString()}}
			if protocol == "trojan" {
				members[0].Password = strings.Repeat("a", 64)
				members[1].Password = strings.Repeat("b", 64)
			}
			input := VLESS{TLSNode: TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "example.com", Members: members, Reality: &Reality{Target: target.Listener.Addr().String(), PrivateKey: base64.RawURLEncoding.EncodeToString(private.Bytes()), ShortID: "0123456789abcdef"}}, Flow: flow}
			machineID, nodeID := uuid.NewString(), uuid.NewString()
			runtime := NewFleet(machineID, nil)
			apply := func(revision uint64, value VLESS) error {
				members := make([]nodeconfig.Member, len(value.Members))
				for i, m := range value.Members {
					members[i] = nodeconfig.Member{ID: m.ID, Password: m.Password}
				}
				return runtime.Apply(nodeconfig.Snapshot{MachineID: machineID, Revision: revision, Nodes: []nodeconfig.Node{{ID: nodeID, MachineID: machineID, Revision: revision, RealityPrivateKey: value.Reality.PrivateKey, RealityPublicKey: public, Settings: nodeconfig.Settings{Protocol: protocol, Security: "reality", Listen: value.Listen, Port: value.Port, Server: "127.0.0.1", ServerPort: value.Port, ServerName: value.ServerName, Flow: value.Flow, RealityTarget: value.Reality.Target, RealityShortID: value.Reality.ShortID}, Members: members}}})
			}
			sample := func() (Usage, error) { samples, err := runtime.Samples(); return samples[nodeID], err }
			if err := apply(1, input); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { runtime.Close() })
			if len(runtime.AppliedCertificates()) != 0 {
				t.Fatal("Reality exposed certificate metadata")
			}
			transfer := func(identity, shortID string) error {
				settings := map[string]any{"vnext": []any{map[string]any{"address": "127.0.0.1", "port": port, "users": []any{map[string]any{"id": identity, "encryption": "none", "flow": flow}}}}}
				if protocol == "trojan" {
					settings = map[string]any{"servers": []any{map[string]any{"address": "127.0.0.1", "port": port, "password": identity}}}
				}
				client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": protocol, "settings": settings, "streamSettings": map[string]any{"network": "tcp", "security": "reality", "realitySettings": map[string]any{"serverName": "example.com", "fingerprint": "chrome", "publicKey": public, "shortId": shortID}}}}})
				if err != nil {
					return err
				}
				defer client.Close()
				// The pinned Reality core checks its asynchronous target detector every five seconds.
				ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
				defer cancel()
				conn, err := xray.Dial(ctx, client.Instance, xnet.TCPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(echo.Addr().(*net.TCPAddr).Port)))
				if err != nil {
					return err
				}
				defer conn.Close()
				done := make(chan struct{})
				defer close(done)
				go func() {
					select {
					case <-ctx.Done():
						conn.Close()
					case <-done:
					}
				}()
				payload := []byte("reality member data")
				if _, err = conn.Write(payload); err != nil {
					return err
				}
				received := make([]byte, len(payload))
				_, err = io.ReadFull(conn, received)
				if err == nil && string(received) != string(payload) {
					t.Fatal("payload changed")
				}
				return err
			}
			for _, member := range members {
				if err := transfer(member.Password, input.Reality.ShortID); err != nil {
					t.Fatal("member transfer", err)
				}
			}
			if err := transfer(uuid.NewString(), input.Reality.ShortID); err == nil {
				t.Fatal("unknown UUID accepted")
			}
			if err := transfer(members[0].Password, "fedcba9876543210"); err == nil {
				t.Fatal("wrong short ID accepted")
			}
			before, err := sample()
			if err != nil || len(before.Members) != 2 {
				t.Fatal("member usage missing", err)
			}
			for i, usage := range before.Members {
				if usage.MemberID != members[i].ID || usage.UploadBytes != 19 || usage.DownloadBytes != 19 {
					t.Fatal("member usage mismatch", usage)
				}
			}
			input.Members = members[1:]
			if err := apply(2, input); err != nil {
				t.Fatal(err)
			}
			if err := transfer(members[0].Password, input.Reality.ShortID); err == nil {
				t.Fatal("revoked member accepted")
			}
			if err := transfer(members[1].Password, input.Reality.ShortID); err != nil {
				t.Fatal("remaining member failed", err)
			}
			after, err := sample()
			if err != nil || after.Epoch == before.Epoch || after.Revision != 2 || len(after.Members) != 1 || after.Members[0].MemberID != members[1].ID {
				t.Fatal("replacement accounting mismatch", err)
			}
		})
	}
}

func TestRealityConfiguration(t *testing.T) {
	input := TLSNode{ServerName: "example.com"}
	settings := Reality{Target: "example.com:443", PrivateKey: base64.RawURLEncoding.EncodeToString(make([]byte, 32)), ShortID: "0123456789abcdef"}
	for _, change := range []func(*TLSNode, *Reality){
		func(n *TLSNode, r *Reality) { n.Network = "ws" },
		func(n *TLSNode, r *Reality) { n.WebSocketPath = "/ws" },
		func(n *TLSNode, r *Reality) { n.Certificate = []byte("certificate") },
		func(n *TLSNode, r *Reality) { n.ServerName = "name/invalid" },
		func(n *TLSNode, r *Reality) { r.Target = "/tmp/socket" },
		func(n *TLSNode, r *Reality) { r.Target = "example.com:0" },
		func(n *TLSNode, r *Reality) { r.Target = "example.com:65536" },
		func(n *TLSNode, r *Reality) { r.PrivateKey = "private-secret-invalid" },
		func(n *TLSNode, r *Reality) { r.ShortID = "abc" },
		func(n *TLSNode, r *Reality) { r.ShortID = "0123456789abcdef00" },
	} {
		node, config := input, settings
		change(&node, &config)
		if _, err := realityStream(node, config); err == nil {
			t.Fatal("invalid configuration accepted")
		}
	}
	if _, err := realityStream(input, settings); err != nil {
		t.Fatal(err)
	}
}
