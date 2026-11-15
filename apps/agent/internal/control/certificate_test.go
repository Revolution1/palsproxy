package control

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"math/big"
	"testing"
	"time"
)

func TestExternalCertificateValidation(t *testing.T) {
	now := time.Now()
	caKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	caDER, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	ca, err = x509.ParseCertificate(caDER)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(ca)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{"node.example.invalid"}, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(time.Minute), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, leaf, ca, &key.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private})
	if _, err := ValidateCertificate(certPEM, keyPEM, "node.example.invalid", roots, now); err != nil {
		t.Fatal(err)
	}
	pair, err := ValidateCertificate(certPEM, keyPEM, "node.example.invalid", roots, now)
	if err != nil {
		t.Fatal(err)
	}
	metadata, err := certificateMetadata(pair, "node.example.invalid", true)
	expected := sha256.Sum256(der)
	if err != nil || metadata.FingerprintSHA256 != hex.EncodeToString(expected[:]) || metadata.TrustStore != "local" || metadata.NotAfter != leaf.NotAfter.UTC().Format(time.RFC3339) {
		t.Fatal("incorrect certificate metadata", err)
	}
	encoded, _ := json.Marshal(metadata)
	if bytes.Contains(encoded, []byte("PRIVATE")) || bytes.Contains(encoded, keyPEM) || bytes.Contains(encoded, certPEM) {
		t.Fatal("certificate material exposed")
	}
	for _, tc := range []struct {
		name  string
		roots *x509.CertPool
		at    time.Time
	}{{"other.example.invalid", roots, now}, {"node.example.invalid", x509.NewCertPool(), now}, {"node.example.invalid", roots, now.Add(2 * time.Minute)}, {"node.example.invalid", roots, now.Add(-2 * time.Minute)}} {
		if _, err := ValidateCertificate(certPEM, keyPEM, tc.name, tc.roots, tc.at); err == nil {
			t.Fatal("accepted invalid certificate")
		}
	}
	otherPrivate, _ := x509.MarshalPKCS8PrivateKey(caKey)
	if _, err := ValidateCertificate(certPEM, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: otherPrivate}), "node.example.invalid", roots, now); err == nil {
		t.Fatal("accepted wrong private key")
	}
	if _, err := ValidateCertificate(make([]byte, 1024*1024+1), keyPEM, "node.example.invalid", roots, now); err == nil {
		t.Fatal("accepted oversized certificate")
	}
}
