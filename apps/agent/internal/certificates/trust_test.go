package certificates

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"math/big"
	"testing"
	"time"
)

func TestExplicitTrustBundleRejectsPartialAndNonCAInput(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	der, _ := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
	bundle := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	if _, err := ParseTrustRoots(bundle); err != nil {
		t.Fatal(err)
	}
	ca.IsCA = false
	leaf, _ := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
	for _, bad := range [][]byte{nil, []byte("junk"), append(append([]byte{}, bundle...), []byte("junk")...), append(append([]byte{}, bundle...), bundle...), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leaf}), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: []byte("secret")}), make([]byte, 1024*1024+1)} {
		if _, err := ParseTrustRoots(bad); err == nil {
			t.Fatal("invalid trust input accepted")
		}
	}
}
