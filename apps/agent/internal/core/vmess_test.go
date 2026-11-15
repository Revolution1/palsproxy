package core

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"github.com/google/uuid"
	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
	"io"
	"math/big"
	"net"
	"palsproxy/agent/internal/xhttpconfig"
	"strings"
	"testing"
	"time"
)

func TestUUIDTLSMembers(t *testing.T)    { uuidTLSMembers(t, false) }
func TestXHTTPExtraMembers(t *testing.T) { uuidTLSMembers(t, true) }
func uuidTLSMembers(t *testing.T, extraEnabled bool) {
	for _, variant := range []struct{ protocol, flow, network, mode string }{{"vmess", "", "tcp", ""}, {"vless", "", "tcp", ""}, {"vless", "xtls-rprx-vision", "tcp", ""}, {"vmess", "", "ws", ""}, {"vless", "", "ws", ""}, {"vmess", "", "grpc", ""}, {"vless", "", "grpc", ""}, {"trojan", "", "grpc", ""}, {"trojan", "", "httpupgrade", ""}, {"vmess", "", "httpupgrade", ""}, {"vless", "", "httpupgrade", ""}, {"vmess", "", "xhttp", "stream-one"}, {"vmess", "", "xhttp", "stream-up"}, {"vmess", "", "xhttp", "packet-up"}, {"vless", "", "xhttp", "stream-one"}, {"vless", "", "xhttp", "stream-up"}, {"vless", "", "xhttp", "packet-up"}, {"trojan", "", "xhttp", "stream-one"}, {"trojan", "", "xhttp", "stream-up"}, {"trojan", "", "xhttp", "packet-up"}, {"trojan", "", "h2", ""}, {"vmess", "", "h2", ""}, {"vless", "", "h2", ""}, {"trojan", "", "grpc", "/friends/nested/Stream|MultiStream"}, {"trojan", "", "grpc", "/friends/Direct"}, {"trojan", "", "grpc", "/friends/nested/Tun"}, {"vmess", "", "grpc", "/friends/nested/Stream|MultiStream"}, {"vmess", "", "grpc", "/friends/Direct"}, {"vmess", "", "grpc", "/friends/nested/Tun"}, {"vless", "", "grpc", "/friends/nested/Stream|MultiStream"}, {"vless", "", "grpc", "/friends/Direct"}, {"vless", "", "grpc", "/friends/nested/Tun"}} {
		if extraEnabled && variant.network != "xhttp" {
			continue
		}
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
				members := []Member{{"alice", uuid.NewString()}, {"bob", uuid.NewString()}}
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
					if extraEnabled {
						input.XHTTPExtra = xhttpconfig.Extra{}
						if err := json.Unmarshal([]byte(`{"xPaddingBytes":"200-300","xPaddingObfsMode":true,"xPaddingPlacement":"cookie","xPaddingMethod":"tokenish","sessionPlacement":"header","sessionKey":"X-Pals-Session","seqPlacement":"query","seqKey":"pals_seq","noSSEHeader":true,"scMaxBufferedPosts":30,"serverMaxHeaderBytes":65536}`), &input.XHTTPExtra); err != nil {
							t.Fatal(err)
						}
						if variant.mode == "packet-up" {
							for k, v := range map[string]string{"uplinkHTTPMethod": `"GET"`, "uplinkDataPlacement": `"header"`, "uplinkDataKey": `"X-Pals-Data"`, "uplinkChunkSize": `512`} {
								input.XHTTPExtra[k] = json.RawMessage(v)
							}
						}
					}
				}
				if variant.network == "httpupgrade" {
					input.HTTPUpgradePath = "/palsproxy"
					input.HTTPUpgradeHost = "node.example.invalid"
				}
				if variant.network == "grpc" {
					input.GRPCServiceName = "palsproxy.test"
					if variant.mode != "" {
						input.GRPCServiceName = variant.mode
					}
				}
				if variant.network == "ws" {
					input.WebSocketPath = "/palsproxy?mode=test"
					input.WebSocketHost = "node.example.invalid"
				}
				var server *Instance
				if variant.protocol == "vless" {
					server, err = StartVLESS(VLESS{TLSNode: input, Flow: variant.flow})
				} else if variant.protocol == "trojan" {
					server, err = StartTrojan(input)
				} else {
					server, err = StartVMess(input)
				}
				if err != nil {
					t.Fatal(err)
				}
				defer server.Close()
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
				var udpEcho net.PacketConn
				if (variant.network == "grpc" && variant.mode == "/friends/nested/Stream|MultiStream") || extraEnabled {
					udpEcho, err = net.ListenPacket("udp", "127.0.0.1:0")
					if err != nil {
						t.Fatal(err)
					}
					defer udpEcho.Close()
					go func() {
						packet := make([]byte, 8192)
						for {
							n, peer, e := udpEcho.ReadFrom(packet)
							if e != nil {
								return
							}
							udpEcho.WriteTo(packet[:n], peer)
						}
					}()
				}
				identities := []string{members[0].Password, members[1].Password, uuid.NewString()}
				if variant.network == "h2" {
					identities = append(identities, members[0].Password)
				}
				for i, id := range identities {
					settings := map[string]any{"vnext": []any{map[string]any{"address": "127.0.0.1", "port": port, "users": []any{map[string]any{"id": id, "security": "auto", "encryption": "none", "flow": variant.flow}}}}}
					if variant.protocol == "trojan" {
						settings = map[string]any{"servers": []any{map[string]any{"address": "127.0.0.1", "port": port, "password": id}}}
					}
					xhttpMode := variant.mode
					if variant.network != "xhttp" {
						xhttpMode = ""
					}
					clientService := input.GRPCServiceName
					multi := variant.network == "grpc" && i == 1
					if strings.HasPrefix(clientService, "/") {
						prefix := clientService[:strings.LastIndex(clientService, "/")+1]
						method, alias, hasAlias := strings.Cut(clientService[strings.LastIndex(clientService, "/")+1:], "|")
						clientService = prefix + method
						if multi {
							if !hasAlias {
								alias = method + "Multi"
							}
							clientService = prefix + alias
						}
					}
					clientHost := "node.example.invalid"
					if variant.network == "h2" && i%2 == 1 {
						clientHost = "other.example.invalid"
					}
					if i == 3 {
						clientHost = "unlisted.example.invalid"
					}
					clientXHTTP := map[string]any{"path": "/palsproxy", "host": "node.example.invalid", "mode": xhttpMode}
					if input.XHTTPExtra != nil {
						clientXHTTP["extra"] = input.XHTTPExtra
					}
					client, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none"}, "outbounds": []any{map[string]any{"protocol": variant.protocol, "settings": settings, "streamSettings": testStreamSecurity(map[string]any{"network": variant.network, "httpSettings": map[string]any{"path": "/palsproxy", "host": []string{clientHost}}, "xhttpSettings": clientXHTTP, "httpupgradeSettings": map[string]any{"path": "/palsproxy", "host": "node.example.invalid"}, "grpcSettings": map[string]any{"serviceName": clientService, "multiMode": multi}, "wsSettings": map[string]any{"path": "/palsproxy?mode=test", "host": "node.example.invalid"}, "security": "tls", "tlsSettings": map[string]any{"serverName": "node.example.invalid", "certificates": []any{map[string]any{"usage": "verify", "certificate": strings.Split(string(certPEM), "\n")}}}}, plain)}}})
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
					conn.Close()
					cancel()
					if udpEcho != nil && i < 2 {
						udpStarted := time.Now()
						udpCtx, udpCancel := context.WithTimeout(context.Background(), 3*time.Second)
						packet, e := xray.Dial(udpCtx, client.Instance, xnet.UDPDestination(xnet.ParseAddress("127.0.0.1"), xnet.Port(udpEcho.LocalAddr().(*net.UDPAddr).Port)))
						if e != nil {
							udpCancel()
							client.Close()
							t.Fatal(e)
						}
						packet.SetDeadline(time.Now().Add(2 * time.Second))
						sent := []byte("independent gRPC packet")
						_, e = packet.Write(sent)
						got := make([]byte, len(sent))
						_, readError := io.ReadFull(packet, got)
						udpContextError := udpCtx.Err()
						packet.Close()
						udpCancel()
						if e != nil || readError != nil || string(got) != string(sent) {
							client.Close()
							t.Fatal("UDP forwarding failed", e, readError, "context", udpContextError, "elapsed", time.Since(udpStarted))
						}
					}
					client.Close()
					if i < 2 && (writeErr != nil || readErr != nil || string(received) != string(payload)) {
						t.Fatal("member forwarding failed", writeErr, readErr)
					}
					if i >= 2 && writeErr == nil && readErr == nil {
						t.Fatal("unknown UUID accepted")
					}
				}

			})
		}
	}
}

func testStreamSecurity(stream map[string]any, plain bool) map[string]any {
	if plain {
		stream["security"] = "none"
		delete(stream, "tlsSettings")
	}
	return stream
}
