package core

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	mux "github.com/sagernet/sing-mux"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	xray "github.com/xtls/xray-core/core"
	"palsproxy/agent/internal/multiplexconfig"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
)

type multiplexTestDialer struct {
	client *DiagnosticClient
	dials  atomic.Int32
}

func (d *multiplexTestDialer) DialContext(ctx context.Context, network string, destination M.Socksaddr) (net.Conn, error) {
	d.dials.Add(1)
	// Xray Dial keeps its context for the entire pipe lifetime; the library
	// dial timeout ends as soon as its reusable session is created. The fixture
	// client lifetime and explicit mux.Close own this connection instead.
	return d.client.DialContext(context.WithoutCancel(ctx), network, destination.String())
}
func (d *multiplexTestDialer) ListenPacket(context.Context, M.Socksaddr) (net.PacketConn, error) {
	return nil, errors.New("unexpected native packet dial")
}

func TestMultiplexDecodedTrafficAndLifecycle(t *testing.T) {
	fixture := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	fixture.Close()
	certificate := fixture.TLS.Certificates[0]
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Certificate[0]})
	private, err := x509.MarshalPKCS8PrivateKey(certificate.PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(cert)
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		for _, format := range []string{"yamux", "smux", "h2mux"} {
			for _, padding := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/%s/padding=%v", protocol, format, padding), func(t *testing.T) {
					echo, err := net.Listen("tcp", "127.0.0.1:0")
					if err != nil {
						t.Fatal(err)
					}
					defer echo.Close()
					go func() {
						for {
							conn, err := echo.Accept()
							if err != nil {
								return
							}
							go func() { defer conn.Close(); io.Copy(conn, conn) }()
						}
					}()
					packets, err := net.ListenPacket("udp", "127.0.0.1:0")
					if err != nil {
						t.Fatal(err)
					}
					defer packets.Close()
					go func() {
						data := make([]byte, 65535)
						for {
							n, peer, err := packets.ReadFrom(data)
							if err != nil {
								return
							}
							packets.WriteTo(data[:n], peer)
						}
					}()
					reserve, err := net.Listen("tcp", "127.0.0.1:0")
					if err != nil {
						t.Fatal(err)
					}
					port := uint16(reserve.Addr().(*net.TCPAddr).Port)
					reserve.Close()
					members := []Member{{ID: "alice", Password: strings.Repeat("a", 64)}, {ID: "bob", Password: strings.Repeat("b", 64)}}
					if protocol != "trojan" {
						for i := range members {
							members[i].Password = probeidentity.UUID(members[i].Password)
						}
					}
					transport := nodeTransport(nodeconfig.Node{Settings: nodeconfig.Settings{Listen: "127.0.0.1", Port: port, ServerName: "example.com", Multiplex: &multiplexconfig.Options{Protocol: format, MaxConnections: 1, Padding: padding}}}, members)
					transport.Certificate = cert
					transport.PrivateKey = pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})
					transport.Roots = roots
					managed := &Runtime{}
					defer managed.Close()
					apply := func(revision uint64, value TLSNode) error {
						switch protocol {
						case "trojan":
							return managed.Apply(revision, value)
						case "vmess":
							return managed.ApplyVMess(revision, value)
						default:
							return managed.ApplyVLESS(revision, VLESS{TLSNode: value})
						}
					}
					if err = apply(1, transport); err != nil {
						t.Fatal(err)
					}
					client := func(secret string) *DiagnosticClient {
						t.Helper()
						c, err := NewDiagnosticClient(DiagnosticConnection{Settings: nodeconfig.Settings{Protocol: protocol, ServerName: "example.com", Network: "tcp"}}, "127.0.0.1", port, secret, cert)
						if err != nil {
							t.Fatal(err)
						}
						t.Cleanup(func() { c.Close() })
						return c
					}
					native := client(members[0].Password)
					dialer := &multiplexTestDialer{client: native}
					multiplexed, err := mux.NewClient(mux.Options{Dialer: dialer, Logger: logger.NOP(), Protocol: format, MaxConnections: 1, Padding: padding})
					if err != nil {
						t.Fatal(err)
					}
					defer multiplexed.Close()
					ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
					defer cancel()
					exchange := func(conn net.Conn) {
						t.Helper()
						conn.SetDeadline(time.Now().Add(2 * time.Second))
						if _, err := conn.Write([]byte("alive")); err != nil {
							t.Fatal(err)
						}
						data := make([]byte, 5)
						if _, err := io.ReadFull(conn, data); err != nil || string(data) != "alive" {
							t.Fatal("decoded stream transfer", err)
						}
					}
					first, err := multiplexed.DialContext(ctx, "tcp", M.SocksaddrFromNet(echo.Addr()))
					if err != nil {
						t.Fatal(err)
					}
					defer first.Close()
					exchange(first)
					second, err := multiplexed.DialContext(ctx, "tcp", M.SocksaddrFromNet(echo.Addr()))
					if err != nil {
						t.Fatal(err)
					}
					defer second.Close()
					exchange(second)
					udp, err := multiplexed.ListenPacket(ctx, M.SocksaddrFromNet(packets.LocalAddr()))
					if err != nil {
						t.Fatal(err)
					}
					defer udp.Close()
					udp.SetDeadline(time.Now().Add(2 * time.Second))
					payload := bytes.Repeat([]byte{7}, 8192)
					if _, err = udp.WriteTo(payload, packets.LocalAddr()); err != nil {
						t.Fatal(err)
					}
					reply := make([]byte, 9000)
					n, _, err := udp.ReadFrom(reply)
					if err != nil || !bytes.Equal(reply[:n], payload) {
						t.Fatal("multiplex UDP transfer", err)
					}
					if dialer.dials.Load() != 1 {
						t.Fatal("streams did not share one authenticated connection", dialer.dials.Load())
					}
					ordinary := client(members[1].Password)
					plain, err := ordinary.DialContext(ctx, "tcp", echo.Addr().String())
					if err != nil {
						t.Fatal(err)
					}
					defer plain.Close()
					exchange(plain)
					ordinaryUDP, err := xray.DialUDP(ctx, ordinary.instance.Instance)
					if err != nil {
						t.Fatal(err)
					}
					defer ordinaryUDP.Close()
					ordinaryUDP.SetDeadline(time.Now().Add(2 * time.Second))
					if _, err = ordinaryUDP.WriteTo(payload[:512], packets.LocalAddr()); err != nil {
						t.Fatal(err)
					}
					n, _, err = ordinaryUDP.ReadFrom(reply)
					if err != nil || !bytes.Equal(reply[:n], payload[:512]) {
						t.Fatal("ordinary UDP changed", err)
					}
					var before Usage
					for deadline := time.Now().Add(time.Second); ; {
						before, err = managed.Usage()
						if err != nil {
							t.Fatal(err)
						}
						counts := map[string]MemberUsage{}
						for _, m := range before.Members {
							counts[m.MemberID] = m
						}
						if len(counts) == 2 && counts["alice"].UploadBytes == 8202 && counts["alice"].DownloadBytes == 8202 && counts["bob"].UploadBytes == 517 && counts["bob"].DownloadBytes == 517 {
							break
						}
						if time.Now().After(deadline) {
							t.Fatal("multiplex framing/padding changed member counters", before)
						}
						time.Sleep(time.Millisecond)
					}
					transport.Members = members[1:]
					if err = apply(2, transport); err != nil {
						t.Fatal(err)
					}
					first.SetDeadline(time.Now().Add(time.Second))
					if _, err = first.Read(make([]byte, 1)); err == nil {
						t.Fatal("revoked held stream remained open")
					}
					stale, err := multiplexed.DialContext(ctx, "tcp", M.SocksaddrFromNet(echo.Addr()))
					if err == nil {
						stale.SetDeadline(time.Now().Add(time.Second))
						stale.Write([]byte("deny"))
						if _, err = stale.Read(make([]byte, 1)); err == nil {
							t.Fatal("revoked identity reconnected")
						}
						stale.Close()
					}
					renewed := client(members[1].Password)
					kept, err := renewed.DialContext(ctx, "tcp", echo.Addr().String())
					if err != nil {
						t.Fatal(err)
					}
					defer kept.Close()
					exchange(kept)
					after, err := managed.Usage()
					if err != nil || after.Epoch == before.Epoch || len(after.Members) != 1 || after.Members[0].MemberID != "bob" {
						t.Fatal("replacement epoch/audience incorrect", err)
					}
				})
			}
		}
	}
}

// Linux execution explicitly selects a host without tcp-brutal; never load a module.
func TestMultiplexBrutalMissingKernelNeverAcknowledges(t *testing.T) {
	if runtime.GOOS == "linux" && os.Getenv("PALSPROXY_TEST_EXPECT_NO_BRUTAL") != "1" {
		t.Skip("select a Linux host without tcp-brutal explicitly")
	}
	fixture := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	fixture.Close()
	certificate := fixture.TLS.Certificates[0]
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Certificate[0]})
	private, err := x509.MarshalPKCS8PrivateKey(certificate.PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM(cert)
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			reserve, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := uint16(reserve.Addr().(*net.TCPAddr).Port)
			reserve.Close()
			secret := strings.Repeat("a", 64)
			if protocol != "trojan" {
				secret = probeidentity.UUID(secret)
			}
			node := TLSNode{Roots: roots, Listen: "127.0.0.1", Port: port, ServerName: "example.com", Certificate: cert, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Members: []Member{{ID: "alice", Password: secret}}, Multiplex: &multiplexconfig.Options{Protocol: "yamux", Brutal: &multiplexconfig.Brutal{UpMbps: 1, DownMbps: 1}}}
			managed := &Runtime{}
			defer managed.Close()
			apply := func() error {
				switch protocol {
				case "trojan":
					return managed.Apply(1, node)
				case "vmess":
					return managed.ApplyVMess(1, node)
				default:
					return managed.ApplyVLESS(1, VLESS{TLSNode: node})
				}
			}
			if err := apply(); err == nil {
				t.Fatal("Brutal acknowledged despite unavailable host capability")
			}
			if state := managed.State(); state.DesiredRevision != 1 || state.AppliedRevision != 0 || state.CoreState != "failed" {
				t.Fatalf("failed capability must not ACK: %+v", state)
			}
			listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port)))
			if err != nil {
				t.Fatalf("failed start kept production port: %v", err)
			}
			listener.Close()
			// Explicitly disabling Brutal, while retaining normal mux, can retry the failed revision.
			node.Multiplex.Brutal = nil
			if err := apply(); err != nil {
				t.Fatal(err)
			}
			if state := managed.State(); state.AppliedRevision != 1 || state.CoreState != "running" {
				t.Fatalf("normal mux did not recover: %+v", state)
			}
		})
	}
}
