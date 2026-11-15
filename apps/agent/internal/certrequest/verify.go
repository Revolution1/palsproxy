package certrequest

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"crypto/x509"
	"encoding/asn1"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"strings"
)

// ValidatePublic verifies the exact public request without accessing a node key.
// Domain authorization still belongs to the control plane.
func ValidatePublic(input Public) error {
	if ValidateIntent(input.Intent) != nil || len(input.CSR) > 24576 || !strings.HasPrefix(strings.TrimSpace(input.CSR), "-----BEGIN CERTIFICATE REQUEST-----") {
		return errors.New("invalid public certificate request")
	}
	block, rest := pem.Decode([]byte(input.CSR))
	if block == nil || block.Type != "CERTIFICATE REQUEST" || len(block.Headers) != 0 || len(bytes.TrimSpace(rest)) != 0 || len(block.Bytes) > 16384 {
		return errors.New("invalid public certificate request")
	}
	if _, err := parseRequest(block.Bytes, input.Intent); err != nil {
		return err
	}
	digest := sha256.Sum256(block.Bytes)
	if hex.EncodeToString(digest[:]) != input.SHA256 {
		return errors.New("certificate request fingerprint mismatch")
	}
	return nil
}
func parseRequest(der []byte, intent Intent) (*x509.CertificateRequest, error) {
	fail := errors.New("invalid certificate request")
	request, err := x509.ParseCertificateRequest(der)
	if err != nil || request.CheckSignature() != nil || request.SignatureAlgorithm != x509.ECDSAWithSHA256 || request.Subject.String() != "" {
		return nil, fail
	}
	key, ok := request.PublicKey.(*ecdsa.PublicKey)
	if !ok || key.Curve != elliptic.P256() || len(request.Attributes) != 1 || len(request.Attributes[0].Value) != 1 || !request.Attributes[0].Type.Equal(asn1.ObjectIdentifier{1, 2, 840, 113549, 1, 9, 14}) || len(request.Extensions) != 1 || !request.Extensions[0].Id.Equal(asn1.ObjectIdentifier{2, 5, 29, 17}) {
		return nil, fail
	}
	// Canonical SAN must contain just this one dNSName, including no unsupported
	// GeneralName variants that x509 may otherwise omit from its parsed fields.
	expected, err := asn1.Marshal([]asn1.RawValue{{Class: 2, Tag: 2, Bytes: []byte(intent.ServerName)}})
	if err != nil || !bytes.Equal(request.Extensions[0].Value, expected) {
		return nil, fail
	}
	return request, nil
}
