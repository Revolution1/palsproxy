package core

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sagernet/sing-quic/hysteria"
	"github.com/sagernet/sing-quic/hysteria2"
	"github.com/sagernet/sing-quic/tuic"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
)

type hysteriaTestClient struct {
	*hysteria.Client
	destination M.Socksaddr
}

func (c *hysteriaTestClient) ListenPacket(ctx context.Context) (net.PacketConn, error) {
	return c.Client.ListenPacket(ctx, c.destination)
}

type quicTestClient interface {
	DialConn(context.Context, M.Socksaddr) (net.Conn, error)
	ListenPacket(context.Context) (net.PacketConn, error)
	CloseWithError(error) error
}

func TestQUICMemberTrafficAndRevocation(t *testing.T) {
	certificateFixture := httptest.NewTLSServer(http.NotFoundHandler())
	defer certificateFixture.Close()
	certificate := certificateFixture.Certificate()
	roots := x509.NewCertPool()
	roots.AddCert(certificate)
	key, err := x509.MarshalPKCS8PrivateKey(certificateFixture.TLS.Certificates[0].PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	tcpEcho, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer tcpEcho.Close()
	go func() {
		for {
			conn, err := tcpEcho.Accept()
			if err != nil {
				return
			}
			go func() { defer conn.Close(); _, _ = io.Copy(conn, conn) }()
		}
	}()
	udpEcho, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer udpEcho.Close()
	go func() {
		data := make([]byte, 65535)
		for {
			n, peer, err := udpEcho.ReadFrom(data)
			if err != nil {
				return
			}
			_, _ = udpEcho.WriteTo(data[:n], peer)
		}
	}()
	for _, name := range []string{"hysteria", "hysteria2", "tuic", "tuic-custom-stream"} {
		t.Run(name, func(t *testing.T) {
			protocol := name
			protocols := []string{"h3"}
			if name == "tuic-custom-stream" {
				protocol = "tuic"
				protocols = []string{"palsproxy-test", "palsproxy-fallback"}
			}
			reserved, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			address := M.SocksaddrFromNet(reserved.LocalAddr())
			reserved.Close()
			transport := TLSNode{Listen: "127.0.0.1", Port: address.Port, ServerName: "example.com", Roots: roots, Certificate: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw}), PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: key})}
			accounts := []TUICMember{{ID: "alice", UUID: uuid.NewString(), Password: strings.Repeat("a", 64)}, {ID: "bob", UUID: uuid.NewString(), Password: strings.Repeat("b", 64)}}
			var runtime Runtime
			defer runtime.Close()
			apply := func(revision uint64, members []TUICMember) error {
				if protocol == "tuic" {
					return runtime.ApplyTUIC(revision, TUIC{Transport: transport, Accounts: members, CongestionControl: "cubic", ALPN: protocols})
				}
				input := Hysteria2{Transport: transport, IgnoreClientBandwidth: true}
				for _, member := range members {
					input.Transport.Members = append(input.Transport.Members, Member{ID: member.ID, Password: member.Password})
				}
				if protocol == "hysteria" {
					return runtime.ApplyHysteria(revision, Hysteria{Transport: input.Transport, SendBPS: 12500000, ReceiveBPS: 12500000})
				}
				return runtime.ApplyHysteria2(revision, input)
			}
			if err := apply(1, accounts); err != nil {
				t.Fatal(err)
			}
			clientFor := func(account TUICMember) quicTestClient {
				t.Helper()
				config := &standardTLSConfig{config: &tls.Config{RootCAs: roots, ServerName: "example.com", NextProtos: protocols, MinVersion: tls.VersionTLS13}}
				var client quicTestClient
				var err error
				if protocol == "hysteria" {
					config.SetNextProtos([]string{"hysteria"})
					var legacy *hysteria.Client
					legacy, err = hysteria.NewClient(hysteria.ClientOptions{Context: context.Background(), Dialer: N.SystemDialer, Logger: logger.NOP(), ServerAddress: address, TLSConfig: config, Password: account.Password, SendBPS: 12500000, ReceiveBPS: 12500000})
					client = &hysteriaTestClient{Client: legacy, destination: M.SocksaddrFromNet(udpEcho.LocalAddr())}
				} else if protocol == "tuic" {
					client, err = tuic.NewClient(tuic.ClientOptions{Context: context.Background(), Dialer: N.SystemDialer, ServerAddress: address, TLSConfig: config, UUID: uuid.MustParse(account.UUID), Password: account.Password, CongestionControl: "cubic", UDPStream: name == "tuic-custom-stream"})
				} else {
					client, err = hysteria2.NewClient(hysteria2.ClientOptions{Context: context.Background(), Dialer: N.SystemDialer, Logger: logger.NOP(), ServerAddress: address, TLSConfig: config, Password: account.Password})
				}
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { client.CloseWithError(net.ErrClosed) })
				return client
			}
			transfer := func(client quicTestClient, packet bool, payload string) error {
				ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				defer cancel()
				data := make([]byte, len(payload)+128)
				if packet {
					conn, err := client.ListenPacket(ctx)
					if err != nil {
						return err
					}
					defer conn.Close()
					stop := context.AfterFunc(ctx, func() { conn.Close() })
					defer stop()
					_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
					if _, err := conn.WriteTo([]byte(payload), udpEcho.LocalAddr()); err != nil {
						return err
					}
					n, _, err := conn.ReadFrom(data)
					if err != nil {
						return err
					}
					if string(data[:n]) != payload {
						return io.ErrUnexpectedEOF
					}
					return nil
				}
				conn, err := client.DialConn(ctx, M.SocksaddrFromNet(tcpEcho.Addr()))
				if err != nil {
					return err
				}
				defer conn.Close()
				stop := context.AfterFunc(ctx, func() { conn.Close() })
				defer stop()
				_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
				if _, err := conn.Write([]byte(payload)); err != nil {
					return err
				}
				n, err := io.ReadFull(conn, data[:len(payload)])
				if err != nil {
					return err
				}
				if string(data[:n]) != payload {
					return io.ErrUnexpectedEOF
				}
				return nil
			}
			clients := make(map[string]quicTestClient)
			for _, account := range accounts {
				client := clientFor(account)
				clients[account.ID] = client
				for _, packet := range []bool{false, true} {
					if err := transfer(client, packet, strings.Repeat(account.ID, 800)); err != nil {
						t.Fatal("authenticated transfer failed", err)
					}
				}
			}
			sample := awaitEchoUsage(t, runtime.Usage, func(id string) int64 { return int64(len(id) * 800 * 2) })
			wrong := accounts[0]
			wrong.Password = strings.Repeat("x", 64)
			if err := transfer(clientFor(wrong), false, "denied"); err == nil {
				t.Fatal("wrong credential accepted")
			}
			var before []nodeconfig.Member
			for _, a := range accounts {
				before = append(before, nodeconfig.Member{ID: a.ID, Password: a.Password, UUID: a.UUID})
			}
			after := append([]nodeconfig.Member(nil), before...)
			rotated := accounts[0]
			rotated.Password = strings.Repeat("r", 64)
			after[0].Password = rotated.Password
			if err := runtime.changeAccess(2, before, after, nil); err != nil {
				t.Fatal(err)
			}
			if err := transfer(clients[rotated.ID], false, "stale"); err == nil {
				t.Fatal("idle QUIC connection survived rotation")
			}
			if err := transfer(clientFor(rotated), false, "new"); err != nil {
				t.Fatal(err)
			}
			// A hot credential change preserves the other authenticated transport.
			for _, packet := range []bool{false, true} {
				if err := transfer(clients[accounts[1].ID], packet, "retained"); err != nil {
					t.Fatal("unrelated session failed during hot update", err)
				}
			}
			// A full listener replacement closes every transport. Check credentials
			// with fresh clients instead of racing asynchronous QUIC close delivery.
			if err := apply(3, accounts[1:]); err != nil {
				t.Fatal(err)
			}
			if err := transfer(clientFor(rotated), true, "revoked"); err == nil {
				t.Fatal("revoked member accepted")
			}
			if err := transfer(clientFor(accounts[1]), true, "retained"); err != nil {
				t.Fatal("retained member rejected", err)
			}
			next, err := runtime.Usage()
			if err != nil || next.Epoch == sample.Epoch || len(next.Members) != 1 {
				t.Fatal("invalid replacement epoch")
			}
			if err := apply(4, nil); err == nil {
				t.Fatal("empty audience accepted")
			}
			if _, err := runtime.Usage(); err == nil {
				t.Fatal("failed replacement retained counters")
			}
		})
	}
}
