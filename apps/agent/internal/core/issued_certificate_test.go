package core

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"

	"math/big"
	"net"
	"os"
	"palsproxy/agent/internal/control"
	"path/filepath"
	"testing"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/nodeconfig"
)

func TestFleetLoadsOnlyExactIssuedBindingAndPresentsItOverTLS(t *testing.T) {
	for _, protocol := range []string{"trojan", "vmess", "vless"} {
		t.Run(protocol, func(t *testing.T) {
			intent := certrequest.Intent{RequestID: "33333333-3333-4333-8333-333333333333", MachineID: "11111111-1111-4111-8111-111111111111", NodeID: "22222222-2222-4222-8222-222222222222", NodeRevision: 1, ServerName: "node.example.invalid"}
			dir := t.TempDir()
			os.Chmod(dir, 0700)
			store, err := certrequest.Open(dir, "https://panel.example.invalid", intent.MachineID)
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			public, err := store.Prepare(intent)
			if err != nil {
				t.Fatal(err)
			}
			b, _ := pem.Decode([]byte(public.CSR))
			csr, err := x509.ParseCertificateRequest(b.Bytes)
			if err != nil {
				t.Fatal(err)
			}
			now := time.Now().UTC().Truncate(time.Second)
			key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
			ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour)}
			der, err := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
			if err != nil {
				t.Fatal(err)
			}
			ca, _ = x509.ParseCertificate(der)
			roots := x509.NewCertPool()
			roots.AddCert(ca)
			leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{intent.ServerName}, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(30 * time.Minute)}
			der, err = x509.CreateCertificate(rand.Reader, leaf, ca, csr.PublicKey, key)
			if err != nil {
				t.Fatal(err)
			}
			chain := append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: ca.Raw})...)
			issued, err := store.Accept(intent, chain, roots, now)
			if err != nil {
				t.Fatal(err)
			}
			material, err := store.Material(intent, public.SHA256, issued.Fingerprint, roots, now)
			if err != nil {
				t.Fatal(err)
			}
			encoded, _ := json.Marshal(material)
			if string(encoded) != "{}" {
				t.Fatal("local material can be serialized")
			}
			listener, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := listener.Addr().(*net.TCPAddr).Port
			listener.Close()
			binding := &nodeconfig.IssuedCertificateBinding{RequestID: intent.RequestID, CSRHash: public.SHA256, Fingerprint: issued.Fingerprint}
			node := nodeconfig.Node{ID: intent.NodeID, MachineID: intent.MachineID, Revision: 1, IssuedCertificate: binding, Settings: nodeconfig.Settings{Protocol: protocol, Listen: "127.0.0.1", Port: uint16(port), Server: intent.ServerName, ServerPort: 443, ServerName: intent.ServerName, CertificateRef: "main"}, Members: []nodeconfig.Member{}}
			snapshot := nodeconfig.Snapshot{MachineID: intent.MachineID, Revision: 1, Nodes: []nodeconfig.Node{node}}
			externalDir := t.TempDir()
			os.Chmod(externalDir, 0700)
			if err := os.WriteFile(filepath.Join(externalDir, "ca.pem"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: ca.Raw}), 0600); err != nil {
				t.Fatal(err)
			}
			external, err := control.OpenCertificateStore(externalDir, map[string]control.CertificateFiles{"main": {Certificate: "missing.pem", PrivateKey: "missing-key.pem", CA: "ca.pem"}})
			if err != nil {
				t.Fatal(err)
			}
			defer external.Close()
			fleet := NewFleetWithIssuedCertificates(intent.MachineID, external, store, roots)
			defer fleet.Close()
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal(err)
			}
			conn, err := tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port)), &tls.Config{RootCAs: roots, ServerName: intent.ServerName, MinVersion: tls.VersionTLS12})
			if err != nil {
				t.Fatal(err)
			}
			presented := sha256.Sum256(conn.ConnectionState().PeerCertificates[0].Raw)
			conn.Close()
			if hex.EncodeToString(presented[:]) != issued.Fingerprint || fleet.AppliedCertificates()[intent.NodeID].FingerprintSHA256 != issued.Fingerprint {
				t.Fatal("listener did not load exact issued leaf")
			}
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal("same snapshot reload failed", err)
			}
			identity := fleet.AppliedCertificates()[intent.NodeID].IssuedRequest
			if identity == nil || identity.RequestID != intent.RequestID || identity.CSRHash != issued.CSRHash {
				t.Fatal("missing exact applied certificate identity")
			}
			if fleet.AppliedCertificates()[intent.NodeID].ReloadState != "loaded" {
				t.Fatal("missing loaded state")
			}
			snapshot.Revision = 2
			snapshot.Nodes[0].IssuedCertificate = nil
			if err := fleet.Apply(snapshot); err == nil {
				t.Fatal("issued material adopted as external fallback")
			}
			snapshot.Revision = 3
			snapshot.Nodes[0].IssuedCertificate = binding
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal("cannot reload explicit issued selection", err)
			}
			bad := *binding
			bad.Fingerprint = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
			snapshot.Revision = 4
			snapshot.Nodes[0].IssuedCertificate = &bad
			if err := fleet.Apply(snapshot); err == nil || len(fleet.AppliedCertificates()) != 0 {
				t.Fatal("wrong certificate binding remained applied")
			}
			snapshot.Revision = 5
			snapshot.Nodes[0].Revision = 2
			snapshot.Nodes[0].IssuedCertificate = binding
			if err := fleet.Apply(snapshot); err != nil {
				t.Fatal("current selection failed after member-only publication", err)
			}
			conn, err = tls.DialWithDialer(&net.Dialer{Timeout: time.Second}, "tcp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port)), &tls.Config{RootCAs: roots, ServerName: intent.ServerName, MinVersion: tls.VersionTLS12})
			if err != nil {
				t.Fatal("member publication lost TLS", err)
			}
			conn.Close()
			untrusted := NewFleetWithIssuedCertificates(intent.MachineID, nil, store, nil)
			defer untrusted.Close()
			snapshot.Revision = 1
			snapshot.Nodes[0].Revision = 1
			if err := untrusted.Apply(snapshot); err == nil {
				t.Fatal("panel bypassed operator trust")
			}

		})
	}
}

func TestIssuedBindingNullCannotSilentlySelectExternalMaterial(t *testing.T) {
	raw := []byte(`{"machine_id":"11111111-1111-4111-8111-111111111111","revision":1,"nodes":[{"node_id":"22222222-2222-4222-8222-222222222222","machine_id":"11111111-1111-4111-8111-111111111111","revision":1,"issued_certificate":null,"settings":{"protocol":"trojan","listen":"127.0.0.1","port":8443,"server":"node.example.invalid","server_port":443,"server_name":"node.example.invalid","certificate_ref":"main"},"members":[]}]}`)
	if _, err := nodeconfig.Parse(raw, "11111111-1111-4111-8111-111111111111"); err == nil {
		t.Fatal("null issued selection accepted")
	}
}
