package acmeissuer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"time"

	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/certrequest"
)

var ErrFinalizeUnknown = errors.New("ACME finalization outcome unknown")
var ErrCertificate = errors.New("ACME certificate does not match approved request")

// IssuedChain is public material checked against the original CSR. It does not
// mean the node has received or loaded it. Roots are operator-selected, never CA-supplied.
type IssuedChain struct {
	certrequest.Intent
	CSRHash        string `json:"csr_sha256"`
	OrderURL       string `json:"order_url"`
	CertificateURL string `json:"certificate_url"`
	ChainPEM       string `json:"chain_pem"`
	Fingerprint    string `json:"fingerprint_sha256"`
	NotBefore      string `json:"not_before"`
	NotAfter       string `json:"not_after"`
}

// FinalizeOnce requires a durable one-time claim from its caller. The callback
// must persist that claim after the fresh CA checks and before any finalize POST.
// After an unknown result, use FetchIssued; never automatically call this again.
func (o *Orders) FinalizeOnce(ctx context.Context, input certrequest.Public, orderURL string, roots *x509.CertPool, claim func() error) (IssuedChain, error) {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	if certrequest.ValidatePublic(input) != nil || claim == nil {
		return IssuedChain{}, ErrInput
	}
	observation, err := o.ObserveAuthorization(ctx, input.Intent, orderURL)
	if err != nil {
		return IssuedChain{}, err
	}
	if observation.State != "valid" || observation.OrderState != acme.StatusReady {
		return IssuedChain{}, ErrOrder
	}
	order, err := o.Read(ctx, input.Intent, orderURL)
	if err != nil {
		return IssuedChain{}, err
	}
	if order.Status != acme.StatusReady || (!order.Expires.IsZero() && !order.Expires.After(time.Now())) {
		return IssuedChain{}, ErrOrder
	}
	if err = claim(); err != nil {
		return IssuedChain{}, err
	}
	block, _ := pem.Decode([]byte(input.CSR)) // ValidatePublic checked canonical single CSR.
	der, certURL, err := o.client.CreateOrderCert(ctx, order.FinalizeURL, block.Bytes, true)
	if err != nil {
		return IssuedChain{}, ErrFinalizeUnknown
	}
	// Library polling is not sufficient identity evidence: re-read the original
	// order and require its certificate URL to match the downloaded response.
	current, err := o.Read(ctx, input.Intent, orderURL)
	if err != nil || current.Status != acme.StatusValid || current.CertURL != certURL {
		return IssuedChain{}, ErrFinalizeUnknown
	}
	result, err := o.checkedChain(input, orderURL, certURL, der, roots, time.Now())
	if err != nil {
		return IssuedChain{}, ErrFinalizeUnknown
	}
	return result, nil
}

// FetchIssued retrieves only from the original order; it never finalizes or
// creates an order. Network and validation failures do not permit resubmission.
func (o *Orders) FetchIssued(ctx context.Context, input certrequest.Public, orderURL string, roots *x509.CertPool) (IssuedChain, error) {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	if certrequest.ValidatePublic(input) != nil {
		return IssuedChain{}, ErrInput
	}
	order, err := o.Read(ctx, input.Intent, orderURL)
	if err != nil {
		return IssuedChain{}, err
	}
	if order.Status != acme.StatusValid {
		return IssuedChain{}, ErrOrder
	}
	der, err := o.client.FetchCert(ctx, order.CertURL, true)
	if err != nil {
		return IssuedChain{}, ErrUnavailable
	}
	return o.checkedChain(input, orderURL, order.CertURL, der, roots, time.Now())
}

func (o *Orders) checkedChain(input certrequest.Public, orderURL, certURL string, der [][]byte, roots *x509.CertPool, now time.Time) (IssuedChain, error) {
	if certrequest.ValidatePublic(input) != nil || !o.allowed(orderURL) || !o.allowed(certURL) || len(der) == 0 || len(der) > 10 {
		return IssuedChain{}, ErrCertificate
	}
	block, _ := pem.Decode([]byte(input.CSR))
	csr, err := x509.ParseCertificateRequest(block.Bytes)
	if err != nil {
		return IssuedChain{}, ErrCertificate
	}
	var leaf *x509.Certificate
	intermediates := x509.NewCertPool()
	seen := map[[32]byte]bool{}
	var chain []byte
	for i, raw := range der {
		cert, err := x509.ParseCertificate(raw)
		hash := sha256.Sum256(raw)
		if err != nil || seen[hash] {
			return IssuedChain{}, ErrCertificate
		}
		seen[hash] = true
		if i == 0 {
			leaf = cert
		} else {
			intermediates.AddCert(cert)
		}
		chain = append(chain, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: raw})...)
		if len(chain) > 1024*1024 {
			return IssuedChain{}, ErrCertificate
		}
	}
	if leaf.IsCA || !bytes.Equal(leaf.RawSubjectPublicKeyInfo, csr.RawSubjectPublicKeyInfo) || len(leaf.DNSNames) != 1 || leaf.DNSNames[0] != input.ServerName || len(leaf.IPAddresses) != 0 || len(leaf.EmailAddresses) != 0 || len(leaf.URIs) != 0 || (leaf.Subject.CommonName != "" && leaf.Subject.CommonName != input.ServerName) {
		return IssuedChain{}, ErrCertificate
	}
	if _, err = leaf.Verify(x509.VerifyOptions{DNSName: input.ServerName, Roots: roots, Intermediates: intermediates, CurrentTime: now, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}); err != nil {
		return IssuedChain{}, ErrCertificate
	}
	hash := sha256.Sum256(leaf.Raw)
	return IssuedChain{Intent: input.Intent, CSRHash: input.SHA256, OrderURL: orderURL, CertificateURL: certURL, ChainPEM: string(chain), Fingerprint: hex.EncodeToString(hash[:]), NotBefore: leaf.NotBefore.UTC().Format(time.RFC3339), NotAfter: leaf.NotAfter.UTC().Format(time.RFC3339)}, nil
}
