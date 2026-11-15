package core

import (
	"crypto/x509"
	"encoding/pem"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/nodeconfig"
)

func TestQUICFleetAudienceLifecycle(t *testing.T) {
	fixture := httptest.NewTLSServer(http.NotFoundHandler())
	defer fixture.Close()
	key, err := x509.MarshalPKCS8PrivateKey(fixture.TLS.Certificates[0].PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	cert := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: fixture.Certificate().Raw})
	for name, data := range map[string][]byte{"cert.pem": cert, "ca.pem": cert, "key.pem": pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: key})} {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	store, err := control.OpenCertificateStore(dir, map[string]control.CertificateFiles{"main": {Certificate: "cert.pem", PrivateKey: "key.pem", CA: "ca.pem"}})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	for _, protocol := range []string{"hysteria", "hysteria2", "tuic"} {
		t.Run(protocol, func(t *testing.T) {
			reserve, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			address := reserve.LocalAddr().String()
			port := uint16(reserve.LocalAddr().(*net.UDPAddr).Port)
			reserve.Close()
			machine := "11111111-1111-4111-8111-111111111111"
			id := "22222222-2222-4222-8222-222222222222"
			member := nodeconfig.Member{ID: "33333333-3333-4333-8333-333333333333", Password: strings.Repeat("a", 64)}
			if protocol == "tuic" {
				member.UUID = "44444444-4444-4444-8444-444444444444"
			}
			node := nodeconfig.Node{ID: id, MachineID: machine, Revision: 1, Settings: nodeconfig.Settings{Protocol: protocol, Listen: "127.0.0.1", Port: port, Server: "example.com", ServerPort: port, ServerName: "example.com", CertificateRef: "main", SendBPS: 12500000, ReceiveBPS: 12500000}, Members: []nodeconfig.Member{member}}
			if protocol == "tuic" {
				node.Settings.SendBPS = 0
				node.Settings.ReceiveBPS = 0
			}
			snapshot := nodeconfig.Snapshot{MachineID: machine, Revision: 1, Nodes: []nodeconfig.Node{node}}
			fleet := NewFleet(machine, store)
			defer fleet.Close()
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal(err)
			}
			first, err := fleet.Samples()
			if err != nil || len(first[id].Members) != 1 || len(fleet.AppliedCertificates()) != 1 {
				t.Fatal("missing account or certificate metadata")
			}
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal(err)
			}
			same, err := fleet.Samples()
			if err != nil || same[id].Epoch != first[id].Epoch {
				t.Fatal("repeated revision restarted listener")
			}
			snapshot.Revision = 2
			snapshot.Nodes[0].Revision = 2
			snapshot.Nodes[0].Members = []nodeconfig.Member{}
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal(err)
			}
			empty, err := fleet.Samples()
			if err != nil || len(empty) != 0 || fleet.State().CoreState != "stopped" {
				t.Fatal("empty audience left listener active")
			}
			probe, err := net.ListenPacket("udp", address)
			if err != nil {
				t.Fatal("revoked listener retains UDP port", err)
			}
			probe.Close()
			snapshot.Revision = 3
			snapshot.Nodes[0].Revision = 3
			snapshot.Nodes[0].Members = []nodeconfig.Member{member}
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal(err)
			}
			snapshot.Revision = 4
			snapshot.Nodes[0].Revision = 4
			snapshot.Nodes[0].Settings.Network = "ws"
			if fleet.Apply(snapshot) == nil || fleet.State().CoreState != "failed" {
				t.Fatal("invalid transport did not fail closed")
			}
			probe, err = net.ListenPacket("udp", address)
			if err != nil {
				t.Fatal("failed configuration retains listener", err)
			}
			probe.Close()
		})
	}
}
