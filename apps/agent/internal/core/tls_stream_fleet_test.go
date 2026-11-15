package core

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"github.com/google/uuid"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"io"
	"math/big"
	"net"
	"os"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTLSStreamFleetMemberLifecycle(t *testing.T) {
	for _, variant := range []struct{ protocol, flow, network, mode string }{{"vmess", "", "grpc", ""}, {"vless", "", "grpc", ""}, {"trojan", "", "grpc", ""}, {"trojan", "", "httpupgrade", ""}, {"vmess", "", "httpupgrade", ""}, {"vless", "", "httpupgrade", ""}, {"vmess", "", "xhttp", "stream-one"}, {"vmess", "", "xhttp", "stream-up"}, {"vmess", "", "xhttp", "packet-up"}, {"vless", "", "xhttp", "stream-one"}, {"vless", "", "xhttp", "stream-up"}, {"vless", "", "xhttp", "packet-up"}, {"trojan", "", "xhttp", "stream-one"}, {"trojan", "", "xhttp", "stream-up"}, {"trojan", "", "xhttp", "packet-up"}, {"trojan", "", "h2", ""}, {"vmess", "", "h2", ""}, {"vless", "", "h2", ""}} {
		for _, plain := range []bool{false, true} {
			if plain && (variant.protocol == "trojan" || variant.flow != "") {
				continue
			}
			suffix := ""
			if plain {
				suffix = "/none"
			}
			t.Run(variant.protocol+"/"+variant.flow+"/"+variant.network+"/"+variant.mode+suffix, func(t *testing.T) {
				key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
				if err != nil {
					t.Fatal(err)
				}
				cert := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"node.example.invalid"}, NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
				der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
				if err != nil {
					t.Fatal(err)
				}
				private, err := x509.MarshalPKCS8PrivateKey(key)
				if err != nil {
					t.Fatal(err)
				}
				certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
				roots := x509.NewCertPool()
				roots.AppendCertsFromPEM(certPEM)

				listener, err := net.Listen("tcp", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				port := uint16(listener.Addr().(*net.TCPAddr).Port)
				listener.Close()
				members := []Member{{uuid.NewString(), uuid.NewString()}, {uuid.NewString(), uuid.NewString()}}
				if variant.protocol == "trojan" {
					members[0].Password = strings.Repeat("a", 64)
					members[1].Password = strings.Repeat("b", 64)
				}
				input := TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "node.example.invalid", Certificate: certPEM, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots, Members: members}
				if plain {
					input.DisableTLS = true
					input.ServerName = ""
					input.Certificate = nil
					input.PrivateKey = nil
					input.Roots = nil
				}
				input.Network = variant.network
				if variant.network == "h2" {
					input.H2Path = "/palsproxy"
					input.H2Hosts = []string{"node.example.invalid", "other.example.invalid"}
				}
				if variant.network == "xhttp" {
					input.XHTTPPath = "/palsproxy"
					input.XHTTPHost = "node.example.invalid"
					input.XHTTPMode = variant.mode
				}
				if variant.network == "httpupgrade" {
					input.HTTPUpgradePath = "/palsproxy"
					input.HTTPUpgradeHost = "node.example.invalid"
				}
				if variant.network == "grpc" {
					input.GRPCServiceName = "palsproxy.test"
				}
				if variant.network == "ws" {
					input.WebSocketPath = "/palsproxy?mode=test"
					input.WebSocketHost = "node.example.invalid"
				}
				dir := t.TempDir()
				if err := os.Chmod(dir, 0700); err != nil {
					t.Fatal(err)
				}
				for name, data := range map[string][]byte{"cert.pem": certPEM, "ca.pem": certPEM, "key.pem": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})} {
					if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
						t.Fatal(err)
					}
				}
				store, err := control.OpenCertificateStore(dir, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "ca.pem"}})
				if err != nil {
					t.Fatal(err)
				}
				defer store.Close()
				machine, nodeID := uuid.NewString(), uuid.NewString()
				node := nodeconfig.Node{ID: nodeID, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: variant.protocol, Listen: input.Listen, Port: port, Server: "node.example.invalid", ServerPort: 443, ServerName: input.ServerName, CertificateRef: "main", Network: variant.network, H2Path: input.H2Path, H2Host: input.H2Host, H2Hosts: input.H2Hosts, XHTTPPath: input.XHTTPPath, XHTTPHost: input.XHTTPHost, XHTTPMode: input.XHTTPMode, HTTPUpgradePath: input.HTTPUpgradePath, HTTPUpgradeHost: input.HTTPUpgradeHost, GRPCServiceName: input.GRPCServiceName}, Members: []nodeconfig.Member{{ID: members[0].ID, Password: members[0].Password}, {ID: members[1].ID, Password: members[1].Password}}}
				if plain {
					node.Settings.Security = "none"
					node.Settings.ServerName = ""
					node.Settings.CertificateRef = ""
					store.Close()
					store = nil
				}
				fleet := NewFleet(machine, store)
				defer fleet.Close()
				apply := func(rev uint64) {
					t.Helper()
					node.Revision = rev
					if err := fleet.Apply(nodeconfig.Snapshot{MachineID: machine, Revision: rev, Nodes: []nodeconfig.Node{node}}); err != nil {
						t.Fatal(err)
					}
				}
				apply(1)
				if plain && len(fleet.AppliedCertificates()) != 0 {
					t.Fatal("plaintext node advertised certificate")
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
				var active net.Conn
				for i, id := range []string{members[0].Password, members[1].Password, members[0].Password, members[1].Password} {
					if i == 2 {
						samples, err := fleet.Samples()
						if err != nil {
							t.Fatal(err)
						}
						seen := map[string]bool{}
						for _, m := range samples[nodeID].Members {
							if m.UploadBytes == 0 || m.DownloadBytes == 0 {
								t.Fatal("missing traffic", m)
							}
							seen[m.MemberID] = true
						}
						if !seen[members[0].ID] || !seen[members[1].ID] || len(seen) != 2 {
							t.Fatal("wrong accounting identities")
						}
						node.Members = node.Members[1:]
						apply(2)
						_ = active.SetDeadline(time.Now().Add(time.Second))
						_, writeErr := active.Write([]byte("revoked"))
						var one [1]byte
						_, readErr := active.Read(one[:])
						if writeErr == nil && readErr == nil {
							t.Fatal("revoked live connection survived")
						}
					}
					settings := map[string]any{"vnext": []any{map[string]any{"address": "127.0.0.1", "port": port, "users": []any{map[string]any{"id": id, "security": "auto", "encryption": "none", "flow": variant.flow}}}}}
					if variant.protocol == "trojan" {
						settings = map[string]any{"servers": []any{map[string]any{"address": "127.0.0.1", "port": port, "password": id}}}
					}
					clientHost := "node.example.invalid"
					if variant.network == "h2" && i%2 == 1 {
						clientHost = "other.example.invalid"
					}
					client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": variant.protocol, "settings": settings, "streamSettings": testStreamSecurity(map[string]any{"network": variant.network, "httpSettings": map[string]any{"path": "/palsproxy", "host": []string{clientHost}}, "xhttpSettings": map[string]any{"path": "/palsproxy", "host": "node.example.invalid", "mode": variant.mode}, "httpupgradeSettings": map[string]any{"path": "/palsproxy", "host": "node.example.invalid"}, "grpcSettings": map[string]any{"serviceName": "palsproxy.test"}, "wsSettings": map[string]any{"path": "/palsproxy?mode=test", "host": "node.example.invalid"}, "security": "tls", "tlsSettings": map[string]any{"serverName": "node.example.invalid", "certificates": []any{map[string]any{"usage": "verify", "certificate": strings.Split(string(certPEM), "\n")}}}}, plain)}}})
					if err != nil {
						t.Fatal(err)
					}
					ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
					conn, err := xray.Dial(ctx, client.Instance, xnet.TCPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(echo.Addr().(*net.TCPAddr).Port)))
					if err != nil {
						cancel()
						client.Close()
						t.Fatal(err)
					}
					conn.SetDeadline(time.Now().Add(2 * time.Second))
					payload := []byte("independent UUID member")
					_, writeErr := conn.Write(payload)
					received := make([]byte, len(payload))
					_, readErr := io.ReadFull(conn, received)
					if i == 0 {
						active = conn
						t.Cleanup(func() { conn.Close(); cancel(); client.Close() })
					} else {
						conn.Close()
						cancel()
						client.Close()
					}
					if i != 2 && (writeErr != nil || readErr != nil || string(received) != string(payload)) {
						t.Fatal("member forwarding failed", writeErr, readErr)
					}
					if i == 2 && writeErr == nil && readErr == nil {
						t.Fatal("unknown UUID accepted")
					}
				}
				node.Members = []nodeconfig.Member{}
				apply(3)
				samples, err := fleet.Samples()
				if err != nil {
					t.Fatal(err)
				}
				if len(samples[nodeID].Members) != 0 {
					t.Fatal("empty audience retained members")
				}
			})
		}
	}
}
