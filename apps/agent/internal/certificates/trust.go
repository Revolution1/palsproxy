package certificates

import (
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"encoding/pem"
	"errors"
)

// ParseTrustRoots accepts an explicit operator bundle, never remote CA material.
// Unlike AppendCertsFromPEM, malformed or unrelated blocks fail the whole bundle.
func ParseTrustRoots(data []byte) (*x509.CertPool, error) {
	fail := errors.New("invalid certificate trust bundle")
	if len(data) == 0 || len(data) > 1024*1024 {
		return nil, fail
	}
	roots := x509.NewCertPool()
	seen := map[[32]byte]bool{}
	rest := bytes.TrimSpace(data)
	for len(rest) > 0 {
		if len(seen) >= 20 || !bytes.HasPrefix(rest, []byte("-----BEGIN CERTIFICATE-----")) {
			return nil, fail
		}
		block, tail := pem.Decode(rest)
		if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 || bytes.Count(rest[:len(rest)-len(tail)], []byte("-----BEGIN ")) != 1 {
			return nil, fail
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		hash := sha256.Sum256(block.Bytes)
		if err != nil || !cert.IsCA || !cert.BasicConstraintsValid || cert.KeyUsage&x509.KeyUsageCertSign == 0 || seen[hash] {
			return nil, fail
		}
		seen[hash] = true
		roots.AddCert(cert)
		rest = bytes.TrimSpace(tail)
	}
	if len(seen) == 0 {
		return nil, fail
	}
	return roots, nil
}
