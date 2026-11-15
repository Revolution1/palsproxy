package control

import (
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"time"
)

// CertificateMetadata describes the validated leaf loaded into a configuration.
// It is not a remote TLS probe or proof that ordinary clients trust a local CA.
type IssuedCertificateIdentity struct {
	RequestID string `json:"request_id"`
	CSRHash   string `json:"csr_sha256"`
}
type CertificateMetadata struct {
	IssuedRequest     *IssuedCertificateIdentity `json:"issued_request,omitempty"`
	ReloadState       string                     `json:"reload_state,omitempty"`
	FingerprintSHA256 string                     `json:"fingerprint_sha256"`
	ServerName        string                     `json:"server_name"`
	NotBefore         string                     `json:"not_before"`
	NotAfter          string                     `json:"not_after"`
	TrustStore        string                     `json:"trust_store"`
}

func certificateMetadata(pair tls.Certificate, serverName string, localRoots bool) (CertificateMetadata, error) {
	if pair.Leaf == nil || len(pair.Leaf.Raw) == 0 {
		return CertificateMetadata{}, errors.New("validated certificate is required")
	}
	sum := sha256.Sum256(pair.Leaf.Raw)
	trust := "system"
	if localRoots {
		trust = "local"
	}
	return CertificateMetadata{FingerprintSHA256: hex.EncodeToString(sum[:]), ServerName: serverName, NotBefore: pair.Leaf.NotBefore.UTC().Format(time.RFC3339), NotAfter: pair.Leaf.NotAfter.UTC().Format(time.RFC3339), TrustStore: trust}, nil
}
