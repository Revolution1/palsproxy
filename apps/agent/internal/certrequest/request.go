// Package certrequest keeps certificate keys local while exporting signed CSRs.
package certrequest

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"net/netip"
	"strings"

	"github.com/google/uuid"
	"golang.org/x/net/idna"
)

type Intent struct {
	RequestID    string `json:"request_id"`
	MachineID    string `json:"machine_id"`
	NodeID       string `json:"node_id"`
	NodeRevision uint64 `json:"node_revision"`
	ServerName   string `json:"server_name"`
}

// Public contains no private key or account credential. CSR hashes are evidence,
// not an authorization to issue: the control plane must check current grants.
type Public struct {
	Intent
	CSR    string `json:"csr_pem"`
	SHA256 string `json:"csr_sha256"`
}
type record struct {
	Intent Intent `json:"intent"`
	Key    []byte `json:"key_pkcs8"`
	CSR    []byte `json:"csr_der"`
}

func validID(value string) bool {
	id, err := uuid.Parse(value)
	return err == nil && id != uuid.Nil && id.String() == value
}
func normalize(input Intent) (Intent, error) {
	fail := errors.New("invalid certificate request intent")
	if len(input.ServerName) > 1024 || !validID(input.RequestID) || !validID(input.MachineID) || !validID(input.NodeID) || input.NodeRevision == 0 || input.NodeRevision > 9007199254740991 {
		return Intent{}, fail
	}
	name, err := idna.Lookup.ToASCII(input.ServerName)
	name = strings.ToLower(name)
	if err != nil || len(name) > 253 || !strings.Contains(name, ".") || strings.HasSuffix(name, ".") {
		return Intent{}, fail
	}
	if _, err := netip.ParseAddr(name); err == nil {
		return Intent{}, fail
	}
	for _, label := range strings.Split(name, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return Intent{}, fail
		}
		for _, r := range label {
			if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
				return Intent{}, fail
			}
		}
	}
	input.ServerName = name
	return input, nil
}
func generate(input Intent) (record, error) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return record{}, err
	}
	der, err := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{DNSNames: []string{input.ServerName}}, key)
	if err != nil {
		return record{}, err
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return record{}, err
	}
	return record{input, private, der}, nil
}
func public(r record, expected Intent) (Public, error) {
	fail := errors.New("stored certificate request is invalid or belongs to another intent")
	if r.Intent != expected || len(r.Key) > 4096 || len(r.CSR) > 16384 {
		return Public{}, fail
	}
	csr, err := parseRequest(r.CSR, expected)
	if err != nil {
		return Public{}, fail
	}
	key, err := x509.ParsePKCS8PrivateKey(r.Key)
	if err != nil {
		return Public{}, fail
	}
	private, ok := key.(*ecdsa.PrivateKey)
	if !ok || private.Curve != elliptic.P256() {
		return Public{}, fail
	}
	pub, ok := csr.PublicKey.(*ecdsa.PublicKey)
	if !ok || !private.PublicKey.Equal(pub) || len(csr.DNSNames) != 1 || csr.DNSNames[0] != expected.ServerName || len(csr.IPAddresses) != 0 || len(csr.EmailAddresses) != 0 || len(csr.URIs) != 0 || csr.Subject.String() != "" {
		return Public{}, fail
	}
	sum := sha256.Sum256(r.CSR)
	return Public{expected, string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE REQUEST", Bytes: r.CSR})), hex.EncodeToString(sum[:])}, nil
}

// ValidateIntent checks public task metadata without generating or reading keys.
func ValidateIntent(input Intent) error {
	normalized, err := normalize(input)
	if err != nil || normalized != input {
		return errors.New("invalid certificate task intent")
	}
	return nil
}
