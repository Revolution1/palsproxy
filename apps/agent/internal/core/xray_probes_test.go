package core

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/probeidentity"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/common/session"
	xray "github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/transport"
)

// The test alias redirects the single public diagnostic destination to a local
// echo endpoint only after the production gate has authorized it.
type probeEchoOutbound struct {
	outbound.Handler
	target xnet.Destination
	calls  *atomic.Int32
}

func (h *probeEchoOutbound) Dispatch(ctx context.Context, link *transport.Link) {
	h.calls.Add(1)
	targets := session.OutboundsFromContext(ctx)
	targets[len(targets)-1].Target = h.target
	h.Handler.Dispatch(ctx, link)
}

func TestXrayDiagnosticIdentityLifecycle(t *testing.T) {
	for _, protocol := range []string{"vmess", "vless", "trojan", "shadowsocks"} {
		t.Run(protocol, func(t *testing.T) {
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
			key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
			certificate := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"node.example.invalid"}, NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
			der, err := x509.CreateCertificate(rand.Reader, certificate, certificate, &key.PublicKey, key)
			if err != nil {
				t.Fatal(err)
			}
			private, _ := x509.MarshalPKCS8PrivateKey(key)
			cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
			roots := x509.NewCertPool()
			roots.AppendCertsFromPEM(cert)
			memberSecret := strings.Repeat("b", 64)
			password := memberSecret
			if protocol == "vmess" || protocol == "vless" {
				password = probeidentity.UUID(memberSecret)
			}
			input := TLSNode{Listen: "127.0.0.1", Port: port, ServerName: "node.example.invalid", Certificate: cert, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots, Members: []Member{{ID: "alice", Password: password}}}
			runtime := &Runtime{}
			defer runtime.Close()
			switch protocol {
			case "vmess":
				err = runtime.ApplyVMess(1, input)
			case "vless":
				err = runtime.ApplyVLESS(1, VLESS{TLSNode: input})
			case "trojan":
				err = runtime.Apply(1, input)
			case "shadowsocks":
				err = runtime.ApplyShadowsocks(1, Shadowsocks{Listen: input.Listen, Port: port, Cipher: "aes-128-gcm", Members: input.Members})
			}
			if err != nil {
				t.Fatal(err)
			}
			before, _ := runtime.Usage()
			gateway := runtime.instance.GetFeature(outbound.ManagerType()).(outbound.Manager).GetHandler("direct").(*probeOutbound)
			var calls atomic.Int32
			gateway.Handler = &probeEchoOutbound{Handler: gateway.Handler, target: xnet.TCPDestination(xnet.LocalHostIP, xnet.Port(echo.Addr().(*net.TCPAddr).Port)), calls: &calls}
			profile := probeidentity.Profile{ID: uuid.NewString(), Username: "probe_" + strings.Repeat("c", 32), Password: strings.Repeat("a", 64), Destination: "93.184.216.34:443", ExpiresAt: time.Now().Add(time.Minute)}
			makeClient := func(credential string) *Instance {
				t.Helper()
				settings := nodeconfig.Settings{Protocol: protocol, Network: "tcp", Server: "node.example.invalid", ServerName: "node.example.invalid", Security: "tls", Cipher: "aes-128-gcm"}
				if protocol == "shadowsocks" {
					settings.Security = "none"
				}
				if protocol == "vmess" || protocol == "vless" {
					credential = probeidentity.UUID(credential)
				}
				client, err := NewDiagnosticClient(DiagnosticConnection{Settings: settings}, "127.0.0.1", port, credential, cert)
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { client.Close() })
				return client.instance
			}
			connect := func(client *Instance, destination xnet.Destination) net.Conn {
				t.Helper()
				ctx, cancel := context.WithCancel(context.Background())
				t.Cleanup(cancel)
				conn, err := xray.Dial(ctx, client.Instance, destination)
				if err != nil {
					t.Fatal(err)
				}
				conn.SetDeadline(time.Now().Add(time.Second))
				return conn
			}
			target := xnet.TCPDestination(xnet.ParseAddress("93.184.216.34"), 443)
			exchange := func(conn net.Conn) {
				t.Helper()
				conn.SetDeadline(time.Now().Add(time.Second))
				if _, err := conn.Write([]byte("alive")); err != nil {
					t.Fatal(err)
				}
				reply := make([]byte, 5)
				if _, err := io.ReadFull(conn, reply); err != nil || string(reply) != "alive" {
					t.Fatal("payload exchange failed", err)
				}
			}
			member := makeClient(memberSecret)
			ordinary := connect(member, target)
			defer ordinary.Close()
			exchange(ordinary)
			if err := runtime.InstallProbe(1, profile); err != nil {
				t.Fatal(err)
			}
			if err := runtime.InstallProbe(1, profile); err != nil {
				t.Fatal("idempotent install", err)
			}
			diagnostic := makeClient(profile.Password)
			// An incorrect destination must not consume admission or reach the outbound.
			previousCalls := calls.Load()
			wrong := connect(diagnostic, xnet.TCPDestination(xnet.ParseAddress("93.184.216.34"), 444))
			wrong.Write([]byte("deny"))
			if _, err := wrong.Read(make([]byte, 1)); err == nil {
				t.Fatal("wrong destination allowed")
			}
			wrong.Close()
			if calls.Load() != previousCalls {
				t.Fatal("wrong destination reached outbound")
			}
			probe := connect(diagnostic, target)
			exchange(probe)
			sample, err := runtime.ProbeUsage()
			if err != nil || len(sample.Probes) != 1 {
				t.Fatal("diagnostic usage unavailable", err)
			}
			if sample.Probes[0].Upload != 5 || sample.Probes[0].Download != 5 {
				t.Fatal("diagnostic usage mismatch")
			}
			if err := runtime.RevokeProbe(profile.ID); err != nil {
				t.Fatal(err)
			}
			probe.SetDeadline(time.Now().Add(time.Second))
			if _, err := probe.Read(make([]byte, 1)); err == nil {
				t.Fatal("live diagnostic stream survived revocation")
			}
			probe.Close()
			deadline := time.Now().Add(time.Second)
			for {
				sample, _ = runtime.ProbeUsage()
				if sample.Probes[0].Final {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("diagnostic sample never finalized")
				}
				time.Sleep(time.Millisecond)
			}
			if err := runtime.AcknowledgeProbe(1, sample.Probes[0]); err != nil {
				t.Fatal(err)
			}
			if err := runtime.InstallProbe(1, profile); err == nil {
				t.Fatal("retired identity revived")
			}
			exchange(ordinary)
			after, _ := runtime.Usage()
			if before.Epoch != after.Epoch || after.Revision != 1 || len(after.Members) != 1 || after.Members[0].MemberID != "alice" {
				t.Fatal("diagnostic task changed member epoch or roster")
			}
			// Exercise real authenticated traffic on two independent accesses.
			// The same ordinary socket must survive both addition and revocation.
			a := nodeconfig.Member{ID: "alice", Password: password}
			secretB := strings.Repeat("d", 64)
			b := nodeconfig.Member{ID: "second", Password: secretB}
			if protocol == "vmess" || protocol == "vless" {
				b.Password = probeidentity.UUID(secretB)
			}
			both := []nodeconfig.Member{a, b}
			if err := runtime.changeAccess(2, []nodeconfig.Member{a}, both, nil); err != nil {
				t.Fatal(err)
			}
			clientB := makeClient(secretB)
			second := connect(clientB, target)
			defer second.Close()
			exchange(ordinary)
			exchange(second)
			var tail Usage
			if err := runtime.changeAccess(3, both, []nodeconfig.Member{a}, func(sample Usage) error { tail = sample; return nil }); err != nil {
				t.Fatal(err)
			}
			if tail.Revision != 2 || len(tail.Members) != 2 || tail.Members[0].UploadBytes != 5 || tail.Members[1].UploadBytes != 5 {
				t.Fatalf("incorrect change boundary: %+v", tail)
			}
			combined, err := accountUsage(tail, map[string][]string{"owner": {"alice", "second"}, "unused": {}})
			if err != nil || len(combined.Accesses) != 2 || combined.Members[0].UploadBytes != 10 || combined.Members[1].DownloadBytes != 0 || combined.Accesses[1].MemberID != "owner" || combined.Accesses[1].DownloadBytes != 5 {
				t.Fatal("incorrect per-subscription or owner total", err)
			}
			assertClosed := func(conn net.Conn) {
				t.Helper()
				conn.SetDeadline(time.Now().Add(time.Second))
				if _, err := conn.Write([]byte("alive")); err != nil {
					return
				}
				if n, err := conn.Read(make([]byte, 5)); n != 0 || err == nil {
					t.Fatal("revoked identity still forwarded data")
				}
			}
			assertClosed(second)
			// Some encrypted transports silently discard an invalid handshake.
			// Verify that a retry cannot reach the target even in that case.
			beforeRetry := calls.Load()
			attempt, cancelAttempt := context.WithTimeout(context.Background(), 500*time.Millisecond)
			retry, err := xray.Dial(attempt, clientB.Instance, target)
			if err == nil {
				_, _ = retry.Write([]byte("alive"))
				<-attempt.Done()
				retry.Close()
			}
			cancelAttempt()
			if calls.Load() != beforeRetry {
				t.Fatal("revoked access reached outbound on reconnect")
			}
			exchange(ordinary)
			latest, err := runtime.Usage()
			if err != nil || latest.Epoch == tail.Epoch || len(latest.Members) != 1 || latest.Members[0].UploadBytes != 5 {
				t.Fatalf("surviving access recounted old bytes: %+v %v", latest, err)
			}
			// Reset metering while keeping the original live connection.
			resetSecond := time.Now().Unix()
			f := &Fleet{meterRevision: 4, boundaries: []int64{resetSecond}, nodes: map[string]*Runtime{"node": runtime}, appliedNodes: map[string]nodeconfig.Node{"node": {AccessOwners: map[string][]string{"owner": {"alice"}}}}}
			if err := f.SealDue(time.Now(), func(_ string, u Usage) error { tail = u; return nil }); err != nil {
				t.Fatal(err)
			}
			if tail.ControlRevision != 4 || tail.SampledAt.Unix() != resetSecond-1 || tail.Accesses[0].UploadBytes != 5 {
				t.Fatal("incorrect metering boundary")
			}
			exchange(ordinary)
			next, err := f.Samples()
			if err != nil || next["node"].Epoch == tail.Epoch || next["node"].Accesses[0].UploadBytes != 5 {
				t.Fatal("meter reset recounted earlier usage")
			}
			// Simulate an idle native mux parent keeping its original user
			// across a password change with no intermediate removal poll.
			idle := &session.Inbound{User: gateway.registry.account(a.ID).xrayUser}
			if gateway.authenticatedCounter(idle) == nil {
				t.Fatal("current parent rejected")
			}
			rotated := a
			secret := strings.Repeat("f", 64)
			rotated.Password = secret
			if protocol == "vmess" || protocol == "vless" {
				rotated.Password = probeidentity.UUID(secret)
			}
			if err := runtime.changeAccess(4, []nodeconfig.Member{a}, []nodeconfig.Member{rotated}, nil); err != nil {
				t.Fatal(err)
			}
			if gateway.authenticatedCounter(idle) != nil {
				t.Fatal("old mux parent retained access")
			}
			fresh := connect(makeClient(secret), target)
			defer fresh.Close()
			exchange(fresh)

		})
	}
}
