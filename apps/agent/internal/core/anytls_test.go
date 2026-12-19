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

	anytls "github.com/anytls/sing-anytls"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/common/uot"
)

func TestAnyTLSMemberTrafficAndRevocation(t *testing.T) {
	certificateFixture := httptest.NewTLSServer(http.NotFoundHandler())
	defer certificateFixture.Close()
	certificate := certificateFixture.Certificate()
	roots := x509.NewCertPool()
	roots.AddCert(certificate)
	key, err := x509.MarshalPKCS8PrivateKey(certificateFixture.TLS.Certificates[0].PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	reserve, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reserve.Addr().(*net.TCPAddr).Port)
	address := reserve.Addr().String()
	reserve.Close()
	input := AnyTLS{Transport: TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "example.com", Roots: roots, Certificate: pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw}), PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: key}), Members: []Member{{ID: "alice", Password: strings.Repeat("a", 64)}, {ID: "bob", Password: strings.Repeat("b", 64)}}}}
	var runtime Runtime
	if err := runtime.ApplyAnyTLS(1, input); err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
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
	clientFor := func(password string) *anytls.Client {
		t.Helper()
		client, err := anytls.NewClient(context.Background(), anytls.ClientConfig{Password: password, Logger: logger.NOP(), DialOut: func(ctx context.Context) (net.Conn, error) {
			return (&tls.Dialer{NetDialer: &net.Dialer{Timeout: time.Second}, Config: &tls.Config{RootCAs: roots, ServerName: "example.com", MinVersion: tls.VersionTLS12}}).DialContext(ctx, "tcp", address)
		}})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { client.Close() })
		return client
	}
	transfer := func(client *anytls.Client, packet bool, message string) error {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		destination := M.SocksaddrFromNet(tcpEcho.Addr())
		if packet {
			destination = uot.RequestDestination(2)
		}
		conn, err := client.CreateProxy(ctx, destination)
		if err != nil {
			return err
		}
		defer conn.Close()
		stop := context.AfterFunc(ctx, func() { conn.Close() })
		defer stop()
		_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
		if packet {
			conn = uot.NewLazyConn(conn, uot.Request{Destination: M.SocksaddrFromNet(udpEcho.LocalAddr())})
		}
		if _, err := conn.Write([]byte(message)); err != nil {
			return err
		}
		received := make([]byte, len(message))
		if _, err := io.ReadFull(conn, received); err != nil {
			return err
		}
		if string(received) != message {
			return io.ErrUnexpectedEOF
		}
		return nil
	}
	for _, member := range input.Transport.Members {
		client := clientFor(member.Password)
		for _, packet := range []bool{false, true} {
			if err := transfer(client, packet, strings.Repeat(member.ID, 800)); err != nil {
				t.Fatal("authenticated transfer failed", err)
			}
		}
	}
	sample := awaitEchoUsage(t, &runtime, 800)
	if err := transfer(clientFor(strings.Repeat("x", 64)), false, "denied"); err == nil {
		t.Fatal("invalid password accepted")
	}
	removed := input.Transport.Members[0]
	idle := clientFor(removed.Password)
	if err := transfer(idle, false, "initial"); err != nil {
		t.Fatal(err)
	}
	var before []nodeconfig.Member
	for _, m := range input.Transport.Members {
		before = append(before, nodeconfig.Member{ID: m.ID, Password: m.Password})
	}
	after := append([]nodeconfig.Member(nil), before...)
	after[0].Password = strings.Repeat("r", 64)
	if err := runtime.changeAccess(2, before, after, nil); err != nil {
		t.Fatal(err)
	}
	if err := transfer(idle, false, "stale"); err == nil {
		t.Fatal("idle AnyTLS session survived rotation")
	}
	if err := transfer(clientFor(after[0].Password), false, "new"); err != nil {
		t.Fatal(err)
	}
	input.Transport.Members = input.Transport.Members[1:]
	if err := runtime.ApplyAnyTLS(3, input); err != nil {
		t.Fatal(err)
	}
	if err := transfer(clientFor(removed.Password), true, "revoked"); err == nil {
		t.Fatal("removed member accepted")
	}
	if err := transfer(clientFor(input.Transport.Members[0].Password), true, "retained"); err != nil {
		t.Fatal("retained member rejected", err)
	}
	next, err := runtime.Usage()
	if err != nil || next.Epoch == sample.Epoch || len(next.Members) != 1 {
		t.Fatal("incorrect accounting epoch")
	}
	input.Transport.Members = nil
	if err := runtime.ApplyAnyTLS(4, input); err == nil {
		t.Fatal("empty audience accepted")
	}
	if _, err := runtime.Usage(); err == nil {
		t.Fatal("failed replacement retained usage")
	}
}

// A client can read the echo before the server's WritePacket returns and
// records the successful download. Require both directions to settle to the
// exact two payloads (TCP and UDP), without delaying successful samples.
func awaitEchoUsage(t *testing.T, runtime *Runtime, repeats int) Usage {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for {
		sample, err := runtime.Usage()
		if err != nil {
			t.Fatal(err)
		}
		if len(sample.Members) != 2 {
			t.Fatal("missing member counters")
		}
		complete := true
		for _, m := range sample.Members {
			expected := int64(len(m.MemberID) * repeats * 2)
			if m.UploadBytes != expected || m.DownloadBytes != expected || m.ActiveIPs != 0 {
				if m.UploadBytes > expected || m.DownloadBytes > expected || m.ActiveIPs != 0 || time.Now().After(deadline) {
					t.Fatalf("expected %d bytes each way and no active IPs, got %+v", expected, m)
				}
				complete = false
			}
		}
		if complete {
			return sample
		}
		time.Sleep(time.Millisecond)
	}
}
