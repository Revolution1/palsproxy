package core

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"io"
	"math/big"
	"net"
	"os"
	"palsproxy/agent/internal/diagnostics"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xtls/xray-core/features/stats"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
)

func TestTrojanRealTLSMembers(t *testing.T) {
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
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	input := Trojan{Listen: "127.0.0.1", Port: uint16(port), ServerName: "node.example.invalid", Certificate: certPEM, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}), Roots: roots, Members: []Member{{"alice", strings.Repeat("a", 32)}, {"bob", strings.Repeat("b", 32)}}}
	instance, err := StartTrojan(input)
	if err != nil {
		t.Fatal(err)
	}
	defer instance.Close()
	logsDir := t.TempDir()
	os.Chmod(logsDir, 0700)
	logs := diagnostics.Start(logsDir, "test")
	defer logs.Close()
	const id = "22222222-2222-4222-8222-222222222222"
	instance.observe(&nodeObserver{logs, id, "trojan", 1})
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
			go func() { defer conn.Close(); conn.SetDeadline(time.Now().Add(3 * time.Second)); io.Copy(conn, conn) }()
		}
	}()
	targetPort := echo.Addr().(*net.TCPAddr).Port
	for _, password := range []string{input.Members[0].Password, input.Members[1].Password, strings.Repeat("x", 32)} {
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 3 * time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: input.ServerName, MinVersion: tls.VersionTLS12})
		if err != nil {
			t.Fatal(err)
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		hash := sha256.Sum224([]byte(password))
		request := append([]byte(hex.EncodeToString(hash[:])+"\r\n"), 1, 1, 127, 0, 0, 1, byte(targetPort>>8), byte(targetPort), 13, 10)
		request = append(request, []byte("palsproxy-echo")...)
		_, writeErr := conn.Write(request)
		response := make([]byte, len("palsproxy-echo"))
		_, readErr := io.ReadFull(conn, response)
		conn.Close()
		if password == strings.Repeat("x", 32) {
			if readErr == nil {
				t.Fatal("invalid member reached target")
			}
			continue
		}
		if writeErr != nil || readErr != nil || string(response) != "palsproxy-echo" {
			t.Fatalf("member connection failed: write=%v read=%v", writeErr, readErr)
		}
	}
	q := diagnostics.Query{ID: id, From: time.Now().Unix() - 120, Until: time.Now().Unix() + 10, Filter: "connections"}
	counts := map[string]int64{}
	for _, e := range logs.Read(context.Background(), q).Items {
		if e.Node != id || e.Protocol != "trojan" {
			t.Fatal("incorrect diagnostic binding")
		}
		counts[e.Code] += e.Count
	}
	if counts["connection_opened"] != 3 || counts["outbound_connected"] != 2 || counts["handshake_failed"] != 1 {
		t.Fatalf("unexpected telemetry %v", counts)
	}
	manager := instance.GetFeature(stats.ManagerType()).(stats.Manager)
	for _, member := range input.Members {
		for _, direction := range []string{"uplink", "downlink"} {
			counter := manager.GetCounter("user>>>" + member.ID + ">>>traffic>>>" + direction)
			if counter == nil || counter.Value() < int64(len("palsproxy-echo")) {
				t.Fatalf("missing per-member %s counter for %s", direction, member.ID)
			}
		}
	}
	if err := instance.Close(); err != nil {
		t.Fatal(err)
	}
	runtime := &Runtime{}
	defer runtime.Close()
	if _, err := runtime.Usage(); err == nil {
		t.Fatal("unconfigured usage must be unavailable")
	}
	if err := runtime.Apply(1, input); err != nil {
		t.Fatal(err)
	}
	initial, err := runtime.Usage()
	if err != nil || initial.Epoch == "" || initial.Revision != 1 || len(initial.Members) != 2 {
		t.Fatalf("invalid initial usage: %v", err)
	}
	for _, member := range initial.Members {
		if member.UploadBytes != 0 || member.DownloadBytes != 0 {
			t.Fatal("idle member has traffic")
		}
	}
	check := func(password string, allowed bool) {
		t.Helper()
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: input.ServerName, MinVersion: tls.VersionTLS12})
		if err != nil {
			if allowed {
				t.Fatal(err)
			}
			return
		}
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(time.Second))
		hash := sha256.Sum224([]byte(password))
		request := append([]byte(hex.EncodeToString(hash[:])+"\r\n"), 1, 1, 127, 0, 0, 1, byte(targetPort>>8), byte(targetPort), 13, 10)
		request = append(request, []byte("check")...)
		_, err = conn.Write(request)
		response := make([]byte, 5)
		if err == nil {
			_, err = io.ReadFull(conn, response)
		}
		if allowed && (err != nil || string(response) != "check") {
			t.Fatal("retained member failed")
		}
		if !allowed && err == nil {
			t.Fatal("revoked member reached target")
		}
	}
	check(strings.Repeat("a", 32), true)
	first, err := runtime.Usage()
	if err != nil || first.Members[0].UploadBytes != 5 || first.Members[0].DownloadBytes != 5 || first.Members[1].UploadBytes != 0 {
		t.Fatalf("wrong member accounting: %+v, %v", first, err)
	}
	again, err := runtime.Usage()
	if err != nil || again.Members[0].UploadBytes != first.Members[0].UploadBytes || again.Members[0].DownloadBytes != first.Members[0].DownloadBytes || again.Epoch != first.Epoch {
		t.Fatal("reading usage reset counters")
	}
	old, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: input.ServerName, MinVersion: tls.VersionTLS12})
	if err != nil {
		t.Fatal(err)
	}
	defer old.Close()
	old.SetDeadline(time.Now().Add(2 * time.Second))
	oldHash := sha256.Sum224([]byte(strings.Repeat("a", 32)))
	oldRequest := append([]byte(hex.EncodeToString(oldHash[:])+"\r\n"), 1, 1, 127, 0, 0, 1, byte(targetPort>>8), byte(targetPort), 13, 10, 'x')
	if _, err := old.Write(oldRequest); err != nil {
		t.Fatal(err)
	}
	if _, err := io.ReadFull(old, make([]byte, 1)); err != nil {
		t.Fatal(err)
	}
	live, err := runtime.Usage()
	if err != nil || live.OnlineCoverage != "core_excludes_loopback" || live.Members[0].ActiveIPs != 0 || live.Members[1].ActiveIPs != 0 {
		t.Fatalf("incorrect live member snapshot: %+v %v", live, err)
	}
	input.Members = input.Members[1:]
	if err := runtime.Apply(2, input); err != nil {
		t.Fatal(err)
	}
	check(strings.Repeat("a", 32), false)
	old.SetDeadline(time.Now().Add(time.Second))
	_, oldWriteErr := old.Write([]byte("x"))
	if oldWriteErr == nil {
		if _, err := io.ReadFull(old, make([]byte, 1)); err == nil {
			t.Fatal("revoked live connection survived replacement")
		} else if timeout, ok := err.(net.Error); ok && timeout.Timeout() {
			t.Fatal("revoked connection timed out without confirmed closure")
		}
	}
	check(strings.Repeat("b", 32), true)
	replaced, err := runtime.Usage()
	if err != nil || replaced.Epoch == first.Epoch || replaced.Revision != 2 || len(replaced.Members) != 1 || replaced.Members[0].MemberID != "bob" || replaced.Members[0].UploadBytes != 5 {
		t.Fatalf("replacement counter epoch invalid: %+v %v", replaced, err)
	}
	if state := runtime.State(); state.AppliedRevision != 2 || state.CoreState != "running" {
		t.Fatal(state)
	}
	if err := runtime.Apply(1, input); err == nil {
		t.Fatal("accepted stale revision")
	}
	if err := runtime.Apply(2, input); err == nil {
		t.Fatal("restarted duplicate revision")
	}
	invalid := input
	invalid.ServerName = "wrong.example.invalid"
	if err := runtime.Apply(3, invalid); err == nil {
		t.Fatal("accepted invalid replacement")
	}
	if state := runtime.State(); state.AppliedRevision != 2 || state.DesiredRevision != 3 || state.CoreState != "failed" {
		t.Fatal(state)
	}
	if _, err := runtime.Usage(); err == nil {
		t.Fatal("failed core reported zero usage")
	}
	check(strings.Repeat("b", 32), false)
	if err := runtime.Apply(2, input); err == nil {
		t.Fatal("rolled back failed revision")
	}
	if err := runtime.Apply(3, input); err != nil {
		t.Fatal(err)
	}
	check(strings.Repeat("b", 32), true)
	// Pausing a managed source may leave a listener with no authorized members.
	// An empty audience must reject old credentials rather than permit anonymous use.
	input.Members = nil
	if err := runtime.Apply(4, input); err != nil {
		t.Fatal(err)
	}
	check(strings.Repeat("a", 32), false)
	check(strings.Repeat("b", 32), false)
	empty, err := runtime.Usage()
	if err != nil || empty.Revision != 4 || len(empty.Members) != 0 {
		t.Fatalf("empty audience usage invalid: %+v %v", empty, err)
	}
	input.Members = []Member{{ID: "bob", Password: strings.Repeat("c", 32)}}
	if err := runtime.Apply(5, input); err != nil {
		t.Fatal(err)
	}
	check(strings.Repeat("b", 32), false)
	check(strings.Repeat("c", 32), true)
	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}
	if state := runtime.State(); state.CoreState != "stopped" {
		t.Fatal(state)
	}
	if _, err := runtime.Usage(); err == nil {
		t.Fatal("stopped core reported zero usage")
	}
	check(strings.Repeat("b", 32), false)
	t.Run("fleet replacement and partial failure", func(t *testing.T) {
		dir := t.TempDir()
		os.Chmod(dir, 0700)
		if err := os.WriteFile(filepath.Join(dir, "cert.pem"), input.Certificate, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "key.pem"), input.PrivateKey, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "ca.pem"), input.Certificate, 0600); err != nil {
			t.Fatal(err)
		}
		store, err := control.OpenCertificateStore(dir, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "ca.pem"}})
		if err != nil {
			t.Fatal(err)
		}
		defer store.Close()
		machine := "11111111-1111-4111-8111-111111111111"
		firstID := "22222222-2222-4222-8222-222222222222"
		secondID := "33333333-3333-4333-8333-333333333333"
		fleet := NewFleet(machine, store)
		defer fleet.Close()
		first := nodeconfig.Node{ID: firstID, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: "trojan", Listen: "127.0.0.1", Port: uint16(port), Server: "node.example.invalid", ServerPort: uint16(port), ServerName: input.ServerName, CertificateRef: "main"}, Members: []nodeconfig.Member{{ID: "44444444-4444-4444-8444-444444444444", Password: strings.Repeat("b", 64)}}}
		snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{first}}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		metadata := fleet.AppliedCertificates()
		if len(metadata) != 1 || metadata[firstID].TrustStore != "local" || len(metadata[firstID].FingerprintSHA256) != 64 {
			t.Fatal("missing applied certificate metadata")
		}
		delete(metadata, firstID)
		if len(fleet.AppliedCertificates()) != 1 {
			t.Fatal("metadata caller mutated fleet")
		}
		before, _ := fleet.nodes[firstID].Usage()
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		after, _ := fleet.nodes[firstID].Usage()
		if before.Epoch != after.Epoch {
			t.Fatal("unchanged configuration restarted node")
		}
		if err := os.WriteFile(filepath.Join(dir, "key.pem"), []byte("incomplete renewal"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		retainedUsage, _ := fleet.nodes[firstID].Usage()
		if retainedUsage.Epoch != before.Epoch || fleet.AppliedCertificates()[firstID].ReloadState != "retained_previous" {
			t.Fatal("failed renewal restarted node or hid retained certificate")
		}
		snapshot.Revision = 2
		snapshot.Nodes[0].Revision = 2
		snapshot.Nodes[0].Members = []nodeconfig.Member{}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		revokedUsage, _ := fleet.nodes[firstID].Usage()
		if len(revokedUsage.Members) != 0 || revokedUsage.Epoch == before.Epoch {
			t.Fatal("retained certificate prevented member revocation")
		}
		if err := os.WriteFile(filepath.Join(dir, "key.pem"), input.PrivateKey, 0600); err != nil {
			t.Fatal(err)
		}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		if fleet.AppliedCertificates()[firstID].ReloadState != "loaded" {
			t.Fatal("repaired material retained warning")
		}
		renewed := *cert
		renewed.SerialNumber = big.NewInt(2)
		renewed.NotAfter = time.Now().Add(2 * time.Hour)
		renewed.IsCA = false
		renewed.KeyUsage = x509.KeyUsageDigitalSignature
		parent, err := x509.ParseCertificate(der)
		if err != nil {
			t.Fatal(err)
		}
		renewedKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		renewedPrivate, err := x509.MarshalPKCS8PrivateKey(renewedKey)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "key.pem"), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: renewedPrivate}), 0600); err != nil {
			t.Fatal(err)
		}
		renewedDER, err := x509.CreateCertificate(rand.Reader, &renewed, parent, &renewedKey.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "cert.pem"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: renewedDER}), 0600); err != nil {
			t.Fatal(err)
		}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		leafCheck, _ := x509.ParseCertificate(renewedDER)
		if _, err := leafCheck.Verify(x509.VerifyOptions{Roots: roots, DNSName: input.ServerName}); err != nil {
			t.Fatalf("renewal fixture: %v", err)
		}
		if _, err := store.Resolve("main", input.ServerName); err != nil {
			t.Fatalf("replacement validation: %v", err)
		}
		renewedConn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", port), &tls.Config{RootCAs: roots, ServerName: input.ServerName, MinVersion: tls.VersionTLS12})
		if err != nil {
			t.Fatal(err)
		}
		served := sha256.Sum256(renewedConn.ConnectionState().PeerCertificates[0].Raw)
		renewedConn.Close()
		expected := sha256.Sum256(renewedDER)
		if served != expected || fleet.AppliedCertificates()[firstID].FingerprintSHA256 != hex.EncodeToString(expected[:]) {
			t.Fatalf("renewed certificate mismatch: served=%t reported=%t reload=%s", served == expected, fleet.AppliedCertificates()[firstID].FingerprintSHA256 == hex.EncodeToString(expected[:]), fleet.AppliedCertificates()[firstID].ReloadState)
		}
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		secondPort := listener.Addr().(*net.TCPAddr).Port
		listener.Close()
		second := first
		second.ID = secondID
		second.Settings.Port = uint16(secondPort)
		snapshot.Revision = 3
		snapshot.Nodes = append(snapshot.Nodes, second)
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		if len(fleet.nodes) != 2 || fleet.State().AppliedRevision != 3 {
			t.Fatal("missing nodes")
		}
		snapshot.Revision = 4
		snapshot.Nodes = []nodeconfig.Node{second}
		if err := fleet.Apply(snapshot); err != nil {
			t.Fatal(err)
		}
		if conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), time.Second); err == nil {
			conn.Close()
			t.Fatal("removed listener survived")
		}
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", fmt.Sprintf("127.0.0.1:%d", secondPort), &tls.Config{RootCAs: roots, ServerName: input.ServerName, MinVersion: tls.VersionTLS12})
		if err != nil {
			t.Fatal(err)
		}
		conn.Close()
		conflict := first
		conflict.Settings.Port = uint16(secondPort)
		snapshot.Revision = 5
		snapshot.Nodes = append(snapshot.Nodes, conflict)
		if err := fleet.Apply(snapshot); err == nil {
			t.Fatal("accepted colliding listeners")
		}
		if state := fleet.State(); state.CoreState != "failed" || state.AppliedRevision != 4 || len(fleet.nodes) != 0 {
			t.Fatal("partial configuration remained active")
		}
		if len(fleet.AppliedCertificates()) != 0 {
			t.Fatal("failed fleet retained applied certificate metadata")
		}
		occupied, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		defer occupied.Close()
		conflict.Settings.Port = uint16(occupied.Addr().(*net.TCPAddr).Port)
		snapshot.Revision = 6
		snapshot.Nodes = []nodeconfig.Node{second, conflict}
		if err := fleet.Apply(snapshot); err == nil {
			t.Fatal("accepted occupied listener")
		}
		if len(fleet.nodes) != 0 || fleet.State().AppliedRevision != 4 {
			t.Fatal("startup failure left partial state")
		}
		empty := nodeconfig.Snapshot{MachineID: machine, Revision: 7, Nodes: []nodeconfig.Node{}}
		if err := fleet.Apply(empty); err != nil {
			t.Fatal(err)
		}
		if state := fleet.State(); state.AppliedRevision != 7 || state.CoreState != "stopped" {
			t.Fatal("empty set was not applied")
		}
		if err := fleet.Apply(empty); err != nil {
			t.Fatal("empty replay failed")
		}
		changed := empty
		changed.Nodes = []nodeconfig.Node{first}
		if err := fleet.Apply(changed); err == nil {
			t.Fatal("same revision changed content")
		}
		if err := fleet.Apply(snapshot); err == nil {
			t.Fatal("accepted older machine revision")
		}
	})
}
