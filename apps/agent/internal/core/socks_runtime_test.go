package core

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/protocol/socks"
	"github.com/sagernet/sing/protocol/socks/socks5"
)

func TestSOCKSRuntimeTrafficAndRevocation(t *testing.T) {
	for _, secure := range []bool{false, true} {
		t.Run(map[bool]string{false: "plain", true: "tls"}[secure], func(t *testing.T) { testSOCKSRuntime(t, secure) })
	}
}

func testSOCKSRuntime(t *testing.T, secure bool) {
	tcpEcho, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer tcpEcho.Close()
	go func() {
		for {
			c, err := tcpEcho.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); _, _ = io.Copy(c, c) }()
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
	reservation, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := reservation.Addr().String()
	port := reservation.Addr().(*net.TCPAddr).Port
	reservation.Close()
	input := SOCKS{Transport: TLSNode{Listen: "127.0.0.1", Port: uint16(port)}, Accounts: []ProxyAccount{
		{ID: "alice", Username: "opaque-socks-alice", Password: strings.Repeat("a", 32)},
		{ID: "bob", Username: "opaque-socks-bob", Password: strings.Repeat("b", 32)},
	}}
	var clientTLS *tls.Config
	if secure {
		fixture := httptest.NewTLSServer(http.NotFoundHandler())
		defer fixture.Close()
		certificate := fixture.Certificate()
		roots := x509.NewCertPool()
		roots.AddCert(certificate)
		key, err := x509.MarshalPKCS8PrivateKey(fixture.TLS.Certificates[0].PrivateKey)
		if err != nil {
			t.Fatal(err)
		}
		input.TLS = true
		input.Transport.ServerName = "example.com"
		input.Transport.Roots = roots
		input.Transport.Certificate = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw})
		input.Transport.PrivateKey = pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: key})
		clientTLS = &tls.Config{RootCAs: roots, ServerName: "example.com", MinVersion: tls.VersionTLS12}
	}
	var runtime Runtime
	if err := runtime.ApplySOCKS(1, input); err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()
	if secure {
		for _, trust := range []*tls.Config{
			{RootCAs: x509.NewCertPool(), ServerName: "example.com", MinVersion: tls.VersionTLS12},
			{RootCAs: clientTLS.RootCAs, ServerName: "wrong.example.invalid", MinVersion: tls.VersionTLS12},
		} {
			rejected, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", address, trust)
			if err == nil {
				rejected.Close()
				t.Fatal("untrusted TLS peer accepted")
			}
		}
	}
	connect := func(account ProxyAccount, command byte, destination M.Socksaddr) (net.Conn, M.Socksaddr, error) {
		conn, err := net.DialTimeout("tcp", address, time.Second)
		if err != nil {
			return nil, M.Socksaddr{}, err
		}
		_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
		if clientTLS != nil {
			secured := tls.Client(conn, clientTLS)
			if err := secured.Handshake(); err != nil {
				conn.Close()
				return nil, M.Socksaddr{}, err
			}
			conn = secured
		}
		response, err := socks.ClientHandshake5(conn, command, destination, account.Username, account.Password)
		if err != nil {
			conn.Close()
			return nil, M.Socksaddr{}, err
		}
		return conn, response.Bind, nil
	}
	for _, account := range []ProxyAccount{
		{Username: input.Accounts[0].Username, Password: strings.Repeat("x", 32)},
		{Username: "unknown-account-user", Password: input.Accounts[0].Password},
		{},
	} {
		rejected, _, err := connect(account, socks5.CommandUDPAssociate, M.ParseSocksaddr("0.0.0.0:0"))
		if err == nil {
			rejected.Close()
			t.Fatal("invalid or anonymous account accepted")
		}
	}
	var active []net.Conn
	for _, account := range input.Accounts {
		tcp, _, err := connect(account, socks5.CommandConnect, M.SocksaddrFromNet(tcpEcho.Addr()))
		if err != nil {
			t.Fatal("TCP authentication failed")
		}
		defer tcp.Close()
		message := []byte(account.ID + "-tcp")
		if _, err := tcp.Write(message); err != nil {
			t.Fatal(err)
		}
		if _, err := io.ReadFull(tcp, make([]byte, len(message))); err != nil {
			t.Fatal(err)
		}
		control, bound, err := connect(account, socks5.CommandUDPAssociate, M.ParseSocksaddr("0.0.0.0:0"))
		if err != nil {
			t.Fatal("UDP authentication failed")
		}
		defer control.Close()
		udp, err := net.Dial("udp", bound.String())
		if err != nil {
			t.Fatal(err)
		}
		packets := socks.NewAssociatePacketConn(udp, M.SocksaddrFromNet(udpEcho.LocalAddr()), control)
		defer packets.Close()
		_ = packets.SetDeadline(time.Now().Add(2 * time.Second))
		payload := strings.Repeat(account.ID, 1000)
		if _, err := packets.Write([]byte(payload)); err != nil {
			t.Fatal(err)
		}
		data := make([]byte, 65535)
		count, err := packets.Read(data)
		if err != nil || string(data[:count]) != payload {
			t.Fatal("UDP large-packet forwarding failed", err)
		}
		active = append(active, tcp, packets)
	}
	sample, err := runtime.Usage()
	if err != nil {
		t.Fatal(err)
	}
	if len(sample.Members) != 2 {
		t.Fatal("missing member samples")
	}
	for _, member := range sample.Members {
		expected := int64(len(member.MemberID)*1000 + len(member.MemberID) + 4)
		if member.UploadBytes != expected || member.DownloadBytes != expected || member.ActiveIPs != 0 {
			t.Fatalf("incorrect member sample: %+v", member)
		}
	}
	removed := input.Accounts[0]
	input.Accounts = input.Accounts[1:]
	if err := runtime.ApplySOCKS(2, input); err != nil {
		t.Fatal(err)
	}
	for _, conn := range active {
		_ = conn.SetReadDeadline(time.Now().Add(100 * time.Millisecond))
		if _, err := conn.Read(make([]byte, 32)); err == nil {
			t.Fatal("old association survived revision")
		}
	}
	if conn, _, err := connect(removed, socks5.CommandConnect, M.SocksaddrFromNet(tcpEcho.Addr())); err == nil {
		conn.Close()
		t.Fatal("removed member authenticated")
	}
	conn, _, err := connect(input.Accounts[0], socks5.CommandConnect, M.SocksaddrFromNet(tcpEcho.Addr()))
	if err != nil {
		t.Fatal("retained member rejected")
	}
	conn.Close()
	next, err := runtime.Usage()
	if err != nil || next.Epoch == sample.Epoch || len(next.Members) != 1 || next.Members[0].MemberID != "bob" {
		t.Fatal("incorrect replacement accounting")
	}
	input.Accounts = nil
	if err := runtime.ApplySOCKS(3, input); err == nil {
		t.Fatal("anonymous listener accepted")
	}
	if _, err := runtime.Usage(); err == nil {
		t.Fatal("failed replacement exposes old usage")
	}
}
