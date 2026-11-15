package certificates

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"time"
)

// Validate checks server certificate trust, identity, validity and key ownership.
// Nil roots uses the system trust store. Private roots must be supplied explicitly by the local operator.
// No errors include PEM content, private keys, or names from untrusted certificates.
func Validate(certPEM, keyPEM []byte, serverName string, roots *x509.CertPool, now time.Time) (tls.Certificate, error) {
	if len(certPEM) == 0 || len(certPEM) > 1024*1024 || len(keyPEM) == 0 || len(keyPEM) > 64*1024 || serverName == "" || now.IsZero() {
		return tls.Certificate{}, errors.New("invalid certificate input")
	}
	pair, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return tls.Certificate{}, errors.New("certificate and private key are invalid or do not match")
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return tls.Certificate{}, errors.New("invalid leaf certificate")
	}
	intermediates := x509.NewCertPool()
	for _, der := range pair.Certificate[1:] {
		cert, err := x509.ParseCertificate(der)
		if err != nil {
			return tls.Certificate{}, errors.New("invalid certificate chain")
		}
		intermediates.AddCert(cert)
	}
	_, err = leaf.Verify(x509.VerifyOptions{DNSName: serverName, Roots: roots, Intermediates: intermediates, CurrentTime: now, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}})
	if err != nil {
		return tls.Certificate{}, errors.New("certificate trust, name, validity or usage verification failed")
	}
	pair.Leaf = leaf
	return pair, nil
}
