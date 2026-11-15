package certrequest

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"net"
	"net/url"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
)

func certificateFixture(t *testing.T) (*Store, Intent, *x509.CertPool, time.Time, func(func(*x509.Certificate)) []byte) {
	t.Helper()
	dir, input := fixture(t)
	s, err := Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	p, err := s.Prepare(input)
	if err != nil {
		t.Fatal(err)
	}
	input = p.Intent
	block, _ := pem.Decode([]byte(p.CSR))
	csr, err := x509.ParseCertificateRequest(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Fixture root"}, IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(24 * time.Hour)}
	der, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	root, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(root)
	issue := func(change func(*x509.Certificate)) []byte {
		t.Helper()
		leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{input.ServerName}, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
		if change != nil {
			change(leaf)
		}
		leafDER, err := x509.CreateCertificate(rand.Reader, leaf, root, csr.PublicKey, caKey)
		if err != nil {
			t.Fatal(err)
		}
		return append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leafDER}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: root.Raw})...)
	}
	return s, input, roots, now, issue
}
func TestIssuedCertificateIsBoundDurableAndNotDeployed(t *testing.T) {
	s, input, roots, now, issue := certificateFixture(t)
	chain := issue(nil)
	first, err := s.Accept(input, chain, roots, now)
	if err != nil {
		t.Fatal(err)
	}
	if first.State != "awaiting_deployment" || first.TrustStore != "local" || len(first.Fingerprint) != 64 {
		t.Fatal("incorrect issued state")
	}
	var wg sync.WaitGroup
	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			next, err := s.Accept(input, append([]byte("\n"), chain...), roots, now)
			if err != nil || next != first {
				t.Errorf("retry changed result: %v", err)
			}
		}()
	}
	wg.Wait()
	dir := filepath.Dir(s.db.Path())
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	got, err := reopened.Certificate(input, roots, now)
	if err != nil || got != first {
		t.Fatal("saved certificate did not survive restart")
	}
	if _, err := reopened.Certificate(input, roots, now.Add(2*time.Hour)); err == nil {
		t.Fatal("read trusted an expired saved certificate")
	}
	if _, err := reopened.Accept(input, chain, roots, now.Add(2*time.Hour)); err == nil {
		t.Fatal("retry ignored expiry")
	}
	if _, err := reopened.Certificate(input, x509.NewCertPool(), now); err == nil {
		t.Fatal("read bypassed changed trust")
	}
	changed := input
	changed.NodeRevision++
	if _, err := reopened.Certificate(changed, roots, now); err == nil {
		t.Fatal("read allowed changed intent")
	}
	if _, err := reopened.SelectedMaterial(changed, first.CSRHash, first.Fingerprint, roots, now); err != nil {
		t.Fatal("current selection cannot reuse original issuance", err)
	}
	changed.ServerName = "foreign.example.invalid"
	if _, err := reopened.SelectedMaterial(changed, first.CSRHash, first.Fingerprint, roots, now); err == nil {
		t.Fatal("selection bypassed original hostname")
	}
	alternative := issue(func(c *x509.Certificate) { c.SerialNumber = big.NewInt(3) })
	if _, err := reopened.Accept(input, alternative, roots, now); err == nil {
		t.Fatal("overwrote an accepted response")
	}
	output, _ := json.Marshal(first)
	if bytes.Contains(output, []byte("PRIVATE")) || bytes.Contains(output, []byte("key_pkcs8")) {
		t.Fatal("private material escaped")
	}
}
func TestIssuedCertificateRejectsWrongIdentityAndUntrustedMaterial(t *testing.T) {
	s, input, roots, now, issue := certificateFixture(t)
	for name, change := range map[string]func(*x509.Certificate){
		"extra IP":       func(c *x509.Certificate) { c.IPAddresses = []net.IP{net.ParseIP("192.0.2.1")} },
		"extra URI":      func(c *x509.Certificate) { c.URIs = []*url.URL{{Scheme: "https", Host: "other.example.invalid"}} },
		"extra email":    func(c *x509.Certificate) { c.EmailAddresses = []string{"owner@example.invalid"} },
		"other CN":       func(c *x509.Certificate) { c.Subject.CommonName = "other.example.invalid" },
		"other DNS":      func(c *x509.Certificate) { c.DNSNames = []string{"other.example.invalid"} },
		"additional DNS": func(c *x509.Certificate) { c.DNSNames = append(c.DNSNames, "extra.example.invalid") },
		"wildcard":       func(c *x509.Certificate) { c.DNSNames = []string{"*.example.invalid"} },
		"CA":             func(c *x509.Certificate) { c.IsCA = true; c.BasicConstraintsValid = true },
		"expired":        func(c *x509.Certificate) { c.NotAfter = now.Add(-time.Second) },
		"future":         func(c *x509.Certificate) { c.NotBefore = now.Add(time.Minute) },
		"client only":    func(c *x509.Certificate) { c.ExtKeyUsage = []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth} },
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := s.Accept(input, issue(change), roots, now); err == nil {
				t.Fatal("accepted unexpected certificate")
			}
		})
	}
	good := issue(nil)
	for _, bad := range [][]byte{[]byte("garbage"), append(append([]byte{}, good...), []byte("garbage")...), append(append([]byte{}, good...), good...), append([]byte("-----BEGIN CERTIFICATE-----\ninvalid\n"), good...), bytes.Repeat([]byte("a"), maxChainBytes+1)} {
		if _, err := s.Accept(input, bad, roots, now); err == nil {
			t.Fatal("accepted malformed response")
		}
	}
	if _, err := s.Accept(input, good, x509.NewCertPool(), now); err == nil {
		t.Fatal("accepted untrusted chain")
	}
	other := input
	other.RequestID = uuid.NewString()
	if _, err := s.Prepare(other); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Accept(other, good, roots, now); err == nil {
		t.Fatal("accepted certificate for another private key")
	}
	if _, err := s.Certificate(input, roots, now); err == nil {
		t.Fatal("invalid response was persisted")
	}
	if _, err := s.Accept(input, good, roots, now); err != nil {
		t.Fatal(err)
	}
	if err := s.db.Update(func(tx *bolt.Tx) error {
		return tx.Bucket(issuedCertificates).Put([]byte(input.RequestID), []byte("corrupt stored chain"))
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Certificate(input, roots, now); err == nil {
		t.Fatal("accepted corrupt stored chain")
	}
	if _, err := s.Accept(input, good, roots, now); err == nil {
		t.Fatal("silently replaced corrupt stored evidence")
	}
}

func TestReceivedEvidenceIsCheckedBeforeStorageAndNeverCreatesKeys(t *testing.T) {
	s, input, roots, now, issue := certificateFixture(t)
	original, err := s.ReadPublic(input)
	if err != nil {
		t.Fatal(err)
	}
	missing := input
	missing.RequestID = uuid.NewString()
	if _, err = s.ReadPublic(missing); err == nil {
		t.Fatal("missing request created a key")
	}
	chain := issue(nil)
	block, _ := pem.Decode(chain)
	leaf, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256(leaf.Raw)
	evidence := IssuedEvidence{CSRHash: original.SHA256, Fingerprint: hex.EncodeToString(hash[:]), NotBefore: leaf.NotBefore.UTC().Format(time.RFC3339), NotAfter: leaf.NotAfter.UTC().Format(time.RFC3339)}
	for _, field := range []string{"csr", "fingerprint", "before", "after", "different_before", "different_after"} {
		wrong := evidence
		switch field {
		case "csr":
			wrong.CSRHash = "wrong"
		case "fingerprint":
			wrong.Fingerprint = "wrong"
		case "before":
			wrong.NotBefore = "wrong"
		case "after":
			wrong.NotAfter = "wrong"
		case "different_before":
			wrong.NotBefore = leaf.NotBefore.Add(time.Millisecond).Format(time.RFC3339Nano)
		case "different_after":
			wrong.NotAfter = leaf.NotAfter.Add(time.Millisecond).Format(time.RFC3339Nano)
		}
		if _, err = s.AcceptWithEvidence(input, chain, roots, now, wrong); err == nil {
			t.Fatal("unverified evidence saved", field)
		}
		if _, err = s.Certificate(input, roots, now); err == nil {
			t.Fatal("failed verification persisted certificate")
		}
	}
	// Equivalent RFC3339 encodings must match the verified instant, not bytes.
	evidence.NotBefore = leaf.NotBefore.UTC().Format("2006-01-02T15:04:05.000Z")
	evidence.NotAfter = leaf.NotAfter.In(time.FixedZone("offset", 8*60*60)).Format(time.RFC3339)
	accepted, err := s.AcceptWithEvidence(input, chain, roots, now, evidence)
	if err != nil || accepted.State != "awaiting_deployment" {
		t.Fatal(accepted, err)
	}
	retry, err := s.ReadPublic(input)
	if err != nil || retry != original {
		t.Fatal("original request changed", err)
	}
}
