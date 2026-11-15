package control

import (
	"crypto/tls"
	"crypto/x509"
	"palsproxy/agent/internal/certificates"
	"time"
)

// ValidateCertificate preserves the existing control adapter entry point.
func ValidateCertificate(certPEM, keyPEM []byte, serverName string, roots *x509.CertPool, now time.Time) (tls.Certificate, error) {
	return certificates.Validate(certPEM, keyPEM, serverName, roots, now)
}
