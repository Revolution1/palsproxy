package core

import (
	"context"
	"github.com/google/uuid"
	"golang.org/x/net/proxy"
	"io"
	"net"
	"palsproxy/agent/internal/probeidentity"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDynamicProbePreservesMemberSessionAndEpoch(t *testing.T) {
	echo, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	go func() {
		for {
			conn, e := echo.Accept()
			if e != nil {
				return
			}
			go func() { defer conn.Close(); io.Copy(conn, conn) }()
		}
	}()
	reservation, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	port := uint16(reservation.Addr().(*net.TCPAddr).Port)
	reservation.Close()
	member := ProxyAccount{ID: "alice", Username: "member_dynamic_123456", Password: strings.Repeat("b", 64)}
	runtime := &Runtime{}
	defer runtime.Close()
	if err = runtime.ApplySOCKS(1, SOCKS{Transport: TLSNode{Listen: "127.0.0.1", Port: port}, Accounts: []ProxyAccount{member}}); err != nil {
		t.Fatal(err)
	}
	runtime.instance.accountProxy.dial = func(ctx context.Context, network, address string) (net.Conn, error) {
		if address == "93.184.216.34:443" {
			address = echo.Addr().String()
		}
		return (&net.Dialer{}).DialContext(ctx, network, address)
	}
	connect := func(user, password, destination string) (net.Conn, error) {
		d, e := proxy.SOCKS5("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(port))), &proxy.Auth{User: user, Password: password}, &net.Dialer{Timeout: time.Second})
		if e != nil {
			return nil, e
		}
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		return d.(proxy.ContextDialer).DialContext(ctx, "tcp", destination)
	}
	ordinary, err := connect(member.Username, member.Password, echo.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer ordinary.Close()
	exchange := func(conn net.Conn) {
		t.Helper()
		conn.SetDeadline(time.Now().Add(time.Second))
		if _, e := conn.Write([]byte("alive")); e != nil {
			t.Fatal(e)
		}
		data := make([]byte, 5)
		if _, e := io.ReadFull(conn, data); e != nil || string(data) != "alive" {
			t.Fatal(string(data), e)
		}
	}
	exchange(ordinary)
	before, _ := runtime.Usage()
	profile := probeidentity.Profile{ID: uuid.NewString(), Username: "probe_dynamic_123456", Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
	if runtime.InstallProbe(2, profile) == nil {
		t.Fatal("stale revision accepted")
	}
	var concurrent sync.WaitGroup
	for range 8 {
		concurrent.Add(1)
		go func() {
			defer concurrent.Done()
			if e := runtime.InstallProbe(1, profile); e != nil {
				t.Error(e)
			}
		}()
	}
	concurrent.Wait()
	replay := profile
	replay.ExpiresAt = profile.ExpiresAt.Round(0).In(time.FixedZone("same instant", 3600))
	if err = runtime.InstallProbe(1, replay); err != nil {
		t.Fatal(err)
	}
	conflict := profile
	conflict.Destination = "93.184.216.35:443"
	if runtime.InstallProbe(1, conflict) == nil {
		t.Fatal("changed identity accepted")
	}
	exchange(ordinary)
	after, _ := runtime.Usage()
	if before.Epoch != after.Epoch || before.Revision != after.Revision {
		t.Fatal("probe restarted ordinary runtime")
	}
	diagnostic, err := connect(profile.Username, profile.Password, profile.Destination)
	if err != nil {
		t.Fatal(err)
	}
	defer diagnostic.Close()
	exchange(diagnostic)
	if err = runtime.RevokeProbe(profile.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = diagnostic.Read(make([]byte, 1)); err == nil {
		t.Fatal("revoked stream remained open")
	} else if timeout, ok := err.(net.Error); ok && timeout.Timeout() {
		t.Fatal("revocation did not stop live stream")
	}
	if runtime.InstallProbe(1, profile) == nil {
		t.Fatal("revoked identity was reinstalled")
	}
	if conn, e := connect(profile.Username, profile.Password, profile.Destination); e == nil {
		conn.Close()
		t.Fatal("revoked credentials accepted")
	}
	exchange(ordinary)
	samples, err := runtime.ProbeUsage()
	if err != nil || len(samples.Probes) != 1 || samples.Probes[0].Upload != 5 || samples.Probes[0].Download != 5 {
		t.Fatal(samples, err)
	}
	wrong := samples.Probes[0]
	wrong.Upload++
	if runtime.AcknowledgeProbe(1, wrong) == nil {
		t.Fatal("acknowledged different counters")
	}
	if err = runtime.AcknowledgeProbe(1, samples.Probes[0]); err != nil {
		t.Fatal(err)
	}
	if err = runtime.AcknowledgeProbe(1, samples.Probes[0]); err != nil {
		t.Fatal("ack replay failed", err)
	}
	remaining, _ := runtime.ProbeUsage()
	if len(remaining.Probes) != 0 {
		t.Fatal("confirmed sample retained")
	}
	if runtime.InstallProbe(1, profile) == nil {
		t.Fatal("late install revived retired identity")
	}
	exchange(ordinary)
	members, _ := runtime.Usage()
	if len(members.Members) != 1 || members.Members[0].MemberID != "alice" || members.Epoch != before.Epoch {
		t.Fatal(members)
	}
}
