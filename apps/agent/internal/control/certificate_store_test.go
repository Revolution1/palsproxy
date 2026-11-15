package control

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCertificateStoreConfinement(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"node.example.invalid"}, NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	write := func(name string, data []byte) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("cert.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
	write("key.pem", pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}))
	if err := os.Symlink("cert.pem", filepath.Join(dir, "current.pem")); err != nil {
		t.Fatal(err)
	}
	mapping := map[string]CertificateFiles{"main": {Certificate: "current.pem", PrivateKey: "key.pem", CA: "cert.pem"}}
	store, err := OpenCertificateStore(dir, mapping)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	// Later mutations to the operator's map cannot redirect a live store.
	mapping["main"] = CertificateFiles{Certificate: "missing", PrivateKey: "missing"}
	if _, err := store.Resolve("main", "node.example.invalid"); err != nil {
		t.Fatal(err)
	}
	previous, err := store.Resolve("main", "node.example.invalid")
	if err != nil {
		t.Fatal(err)
	}
	write("key.pem", []byte("incomplete replacement"))
	retained, err := store.ResolveRetaining("main", "node.example.invalid", &previous)
	if err != nil || retained.Metadata.ReloadState != "retained_previous" || retained.Metadata.FingerprintSHA256 != previous.Metadata.FingerprintSHA256 {
		t.Fatalf("valid prior certificate was not retained: %v", err)
	}
	for _, name := range []string{"other.example.invalid", ""} {
		if _, err := store.ResolveRetaining("main", name, &previous); err == nil {
			t.Fatal("fallback ignored changed name")
		}
	}
	if _, err := store.ResolveRetaining("unknown", "node.example.invalid", &previous); err == nil {
		t.Fatal("fallback ignored alias")
	}
	expired := *template
	expired.NotBefore = time.Now().Add(-2 * time.Hour)
	expired.NotAfter = time.Now().Add(-time.Hour)
	expiredDER, err := x509.CreateCertificate(rand.Reader, &expired, &expired, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	stale := previous
	stale.Certificate = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: expiredDER})
	if _, err := store.ResolveRetaining("main", "node.example.invalid", &stale); err == nil {
		t.Fatal("retained expired certificate")
	}
	write("cert.pem", []byte("invalid current CA bundle"))
	if _, err := store.ResolveRetaining("main", "node.example.invalid", &previous); err == nil {
		t.Fatal("fallback bypassed current trust configuration")
	}
	write("cert.pem", previous.Certificate)
	write("key.pem", previous.PrivateKey)
	recovered, err := store.ResolveRetaining("main", "node.example.invalid", &retained)
	if err != nil || recovered.Metadata.ReloadState != "loaded" {
		t.Fatal("reload warning did not clear")
	}
	if _, err := store.Resolve("main", "other.example.invalid"); err == nil {
		t.Fatal("accepted wrong server name")
	}
	if _, err := store.Resolve("../../key.pem", "node.example.invalid"); err == nil {
		t.Fatal("accepted unknown alias")
	}
	if err := os.Chmod(filepath.Join(dir, "key.pem"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Resolve("main", "node.example.invalid"); err == nil {
		t.Fatal("accepted public private key")
	}
	os.Chmod(filepath.Join(dir, "key.pem"), 0600)
	outside := filepath.Join(t.TempDir(), "outside.pem")
	if err := os.WriteFile(outside, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	os.Remove(filepath.Join(dir, "current.pem"))
	if err := os.Symlink(outside, filepath.Join(dir, "current.pem")); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Resolve("main", "node.example.invalid"); err == nil {
		t.Fatal("escaped certificate root through symlink")
	}
	if other, err := OpenCertificateStore(dir, map[string]CertificateFiles{"bad": {Certificate: "../outside", PrivateKey: "key.pem"}}); err == nil {
		other.Close()
		t.Fatal("accepted escaping mapping")
	}
}
