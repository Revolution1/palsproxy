package core

import (
	"context"
	"github.com/google/uuid"
	"github.com/sagernet/sing/common/auth"
	M "github.com/sagernet/sing/common/metadata"
	"golang.org/x/net/proxy"
	"io"
	"net"
	"net/netip"
	"palsproxy/agent/internal/probeidentity"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestSOCKSProbeIdentityBoundaryAndAccounting(t *testing.T) {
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
	reserve, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := uint16(reserve.Addr().(*net.TCPAddr).Port)
	reserve.Close()
	profile := probeidentity.Profile{ID: uuid.NewString(), Username: "probe_identity_123456", Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
	member := ProxyAccount{ID: "alice", Username: "member_identity_123456", Password: strings.Repeat("b", 64)}
	runtime := &Runtime{}
	defer runtime.Close()
	input := SOCKS{Transport: TLSNode{Listen: "127.0.0.1", Port: port}, Accounts: []ProxyAccount{member}, Probe: &profile}
	if err := runtime.ApplySOCKS(1, input); err != nil {
		t.Fatal(err)
	}
	var dials atomic.Int32
	dial := func(ctx context.Context, network, address string) (net.Conn, error) {
		dials.Add(1)
		if address == profile.Destination {
			address = echo.Addr().String()
		}
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}
	runtime.instance.accountProxy.dial = dial
	connect := func(username, password, destination string) (net.Conn, error) {
		dialer, e := proxy.SOCKS5("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))), &proxy.Auth{User: username, Password: password}, &net.Dialer{Timeout: time.Second})
		if e != nil {
			return nil, e
		}
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		return dialer.(proxy.ContextDialer).DialContext(ctx, "tcp", destination)
	}
	for _, destination := range []string{"127.0.0.1:443", "example.com:443", "93.184.216.34:80", "93.184.216.35:443"} {
		conn, e := connect(profile.Username, profile.Password, destination)
		if e == nil {
			conn.Close()
			t.Fatal("probe escaped target", destination)
		}
	}
	if dials.Load() != 0 {
		t.Fatal("invalid targets reached dial", dials.Load())
	}
	conn, err := connect(profile.Username, profile.Password, profile.Destination)
	if err != nil {
		t.Fatal(err)
	}
	conn.SetDeadline(time.Now().Add(time.Second))
	message := []byte("probe-only")
	conn.Write(message)
	got := make([]byte, len(message))
	if _, err = io.ReadFull(conn, got); err != nil || string(got) != string(message) {
		t.Fatal(string(got), err)
	}
	conn.Close()
	if conn, err = connect(profile.Username, profile.Password, profile.Destination); err == nil {
		conn.Close()
		t.Fatal("probe identity used twice")
	}
	conn, err = connect(member.Username, member.Password, echo.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	conn.Write([]byte("member"))
	got = make([]byte, 6)
	io.ReadFull(conn, got)
	conn.Close()
	sample, err := runtime.Usage()
	if err != nil || len(sample.Members) != 1 || sample.Members[0].MemberID != member.ID {
		t.Fatal(sample, err)
	}
	probe, err := runtime.ProbeUsage()
	if err != nil || len(probe.Probes) != 1 || probe.Probes[0].ID != profile.ID || probe.Probes[0].Upload != int64(len(message)) || probe.Probes[0].Download != int64(len(message)) {
		t.Fatal(probe, err)
	}
	server := runtime.instance.accountProxy
	handler := &accountProxyForwarder{server: server, peer: M.Socksaddr{Addr: netip.MustParseAddr("93.184.216.35"), Port: 1234}}
	if handler.forwardPackets(auth.ContextWithUser(context.Background(), profile.Username), nil) == nil {
		t.Fatal("probe UDP permitted")
	}
	// An expired identity is dropped while ordinary members remain accepted.
	profile.ExpiresAt = time.Now().Add(-time.Second)
	if err = runtime.ApplySOCKS(2, input); err != nil {
		t.Fatal(err)
	}
	if conn, err = connect(profile.Username, profile.Password, profile.Destination); err == nil {
		conn.Close()
		t.Fatal("expired probe accepted")
	}
	conn, err = connect(member.Username, member.Password, echo.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	conn.Close()
	profile.ID = uuid.NewString()
	profile.ExpiresAt = time.Now().Add(250 * time.Millisecond)
	if err = runtime.ApplySOCKS(3, input); err != nil {
		t.Fatal(err)
	}
	runtime.instance.accountProxy.dial = dial
	conn, err = connect(profile.Username, profile.Password, profile.Destination)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(2 * time.Second))
	conn.Write([]byte("x"))
	if _, err = io.ReadFull(conn, make([]byte, 1)); err != nil {
		t.Fatal(err)
	}
	_, err = conn.Read(make([]byte, 1))
	if err == nil {
		t.Fatal("expired probe stayed open")
	}
	if timeout, ok := err.(net.Error); ok && timeout.Timeout() {
		t.Fatal("server did not enforce identity expiry")
	}

}
