package certrequest

import (
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"time"

	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/certificates"
)

var issuedCertificates = []byte("issued-certificates-v1")

const maxChainBytes = 1024 * 1024

// Issued is a verified local result, not proof of a successful listener deployment.
type Issued struct {
	Intent
	State       string `json:"state"`
	CSRHash     string `json:"csr_sha256"`
	Fingerprint string `json:"fingerprint_sha256"`
	NotBefore   string `json:"not_before"`
	NotAfter    string `json:"not_after"`
	TrustStore  string `json:"trust_store"`
}

// canonicalChain accepts only a bounded leaf-first PEM chain. Private keys,
// unrelated PEM blocks, duplicate certificates and trailing garbage are rejected.
func canonicalChain(data []byte) ([]byte, error) {
	fail := errors.New("invalid certificate chain response")
	if len(data) == 0 || len(data) > maxChainBytes {
		return nil, fail
	}
	rest := bytes.TrimSpace(data)
	var result []byte
	seen := map[[32]byte]bool{}
	for len(rest) > 0 {
		if len(seen) >= 10 || !bytes.HasPrefix(rest, []byte("-----BEGIN CERTIFICATE-----")) {
			return nil, fail
		}
		block, tail := pem.Decode(rest)
		if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 || bytes.Count(rest[:len(rest)-len(tail)], []byte("-----BEGIN ")) != 1 {
			return nil, fail
		}
		if _, err := x509.ParseCertificate(block.Bytes); err != nil {
			return nil, fail
		}
		hash := sha256.Sum256(block.Bytes)
		if seen[hash] {
			return nil, fail
		}
		seen[hash] = true
		result = append(result, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: block.Bytes})...)
		rest = bytes.TrimSpace(tail)
	}
	return result, nil
}
func readRequest(tx *bolt.Tx, expected Intent) (record, Public, error) {
	data := tx.Bucket(requests).Get([]byte(expected.RequestID))
	if len(data) == 0 || len(data) > 32768 {
		return record{}, Public{}, errors.New("certificate request is missing or invalid")
	}
	var r record
	if json.Unmarshal(data, &r) != nil {
		return record{}, Public{}, errors.New("stored certificate request is invalid")
	}
	p, err := public(r, expected)
	return r, p, err
}
func verifyIssued(r record, p Public, chain []byte, roots *x509.CertPool, now time.Time) (Issued, error) {
	key := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: r.Key})
	pair, err := certificates.Validate(chain, key, p.ServerName, roots, now)
	if err != nil {
		return Issued{}, errors.New("issued certificate failed trust, key, name or validity checks")
	}
	leaf := pair.Leaf
	// A certificate for a superset or wildcard is not the exact approved request.
	if leaf.IsCA || len(leaf.DNSNames) != 1 || leaf.DNSNames[0] != p.ServerName || len(leaf.IPAddresses) != 0 || len(leaf.EmailAddresses) != 0 || len(leaf.URIs) != 0 || leaf.Subject.CommonName != "" && leaf.Subject.CommonName != p.ServerName {
		return Issued{}, errors.New("issued certificate does not match the requested identity")
	}
	hash := sha256.Sum256(leaf.Raw)
	trust := "system"
	if roots != nil {
		trust = "local"
	}
	return Issued{p.Intent, "awaiting_deployment", p.SHA256, hex.EncodeToString(hash[:]), leaf.NotBefore.UTC().Format(time.RFC3339), leaf.NotAfter.UTC().Format(time.RFC3339), trust}, nil
}

// Accept verifies against the original key and intent before atomically storing
// the first chain. Retries may reformat PEM but cannot replace the saved chain.
// The caller supplies current authorized intent and operator-selected trust roots.
type IssuedEvidence struct{ CSRHash, Fingerprint, NotBefore, NotAfter string }

// AcceptWithEvidence checks the transport metadata against verified certificate
// material before any write. Metadata cannot choose trust roots or local keys.
func (s *Store) AcceptWithEvidence(input Intent, chainPEM []byte, roots *x509.CertPool, now time.Time, evidence IssuedEvidence) (Issued, error) {
	return s.accept(input, chainPEM, roots, now, &evidence)
}
func (s *Store) Accept(input Intent, chainPEM []byte, roots *x509.CertPool, now time.Time) (Issued, error) {
	return s.accept(input, chainPEM, roots, now, nil)
}
func sameCertificateTime(actual, expected string) bool {
	a, errA := time.Parse(time.RFC3339Nano, actual)
	b, errB := time.Parse(time.RFC3339Nano, expected)
	return errA == nil && errB == nil && a.Equal(b)
}

func (s *Store) accept(input Intent, chainPEM []byte, roots *x509.CertPool, now time.Time, evidence *IssuedEvidence) (Issued, error) {
	expected, err := normalize(input)
	if err != nil || expected.MachineID != s.machine {
		return Issued{}, errors.New("invalid or foreign certificate request")
	}
	chain, err := canonicalChain(chainPEM)
	if err != nil {
		return Issued{}, err
	}
	var result Issued
	err = s.db.Update(func(tx *bolt.Tx) error {
		r, p, err := readRequest(tx, expected)
		if err != nil {
			return err
		}
		result, err = verifyIssued(r, p, chain, roots, now)
		if err != nil {
			return err
		}
		if evidence != nil && (evidence.CSRHash != result.CSRHash || evidence.Fingerprint != result.Fingerprint || !sameCertificateTime(evidence.NotBefore, result.NotBefore) || !sameCertificateTime(evidence.NotAfter, result.NotAfter)) {
			return errors.New("issued certificate evidence does not match verified material")
		}
		b, err := tx.CreateBucketIfNotExists(issuedCertificates)
		if err != nil {
			return err
		}
		if old := b.Get([]byte(expected.RequestID)); old != nil {
			if !bytes.Equal(old, chain) {
				return errors.New("a different certificate chain is already saved for this request")
			}
			return nil
		}
		return b.Put([]byte(expected.RequestID), chain)
	})
	if err != nil {
		return Issued{}, err
	}
	return result, nil
}

// Certificate revalidates stored material with current time and trust. It never
// returns a private key or changes listener state, even after a process restart.
func (s *Store) Certificate(input Intent, roots *x509.CertPool, now time.Time) (Issued, error) {
	expected, err := normalize(input)
	if err != nil || expected.MachineID != s.machine {
		return Issued{}, errors.New("invalid or foreign certificate request")
	}
	var result Issued
	err = s.db.View(func(tx *bolt.Tx) error {
		r, p, err := readRequest(tx, expected)
		if err != nil {
			return err
		}
		b := tx.Bucket(issuedCertificates)
		if b == nil {
			return errors.New("no issued certificate is saved")
		}
		chain, err := canonicalChain(b.Get([]byte(expected.RequestID)))
		if err != nil {
			return err
		}
		result, err = verifyIssued(r, p, chain, roots, now)
		return err
	})
	if err != nil {
		return Issued{}, err
	}
	return result, nil
}

// Material returns validated in-memory listener inputs only. It must never be
// serialized into panel responses, logs, usage backups, or ordinary files.
type Material struct {
	Certificate []byte `json:"-"`
	PrivateKey  []byte `json:"-"`
	Metadata    Issued `json:"-"`
}

// SelectedMaterial resolves a current authenticated selection after member-only
// configuration updates. The original request, node, name, key and trust stay fixed.
func (s *Store) SelectedMaterial(input Intent, csrHash, fingerprint string, roots *x509.CertPool, now time.Time) (Material, error) {
	return s.material(input, csrHash, fingerprint, roots, now, true)
}

func (s *Store) Material(input Intent, csrHash, fingerprint string, roots *x509.CertPool, now time.Time) (Material, error) {
	return s.material(input, csrHash, fingerprint, roots, now, false)
}

func (s *Store) material(input Intent, csrHash, fingerprint string, roots *x509.CertPool, now time.Time, selected bool) (Material, error) {
	expected, err := normalize(input)
	if err != nil || expected.MachineID != s.machine {
		return Material{}, errors.New("invalid or foreign certificate request")
	}
	var result Material
	err = s.db.View(func(tx *bolt.Tx) error {
		if selected {
			var original record
			data := tx.Bucket(requests).Get([]byte(expected.RequestID))
			if len(data) == 0 || len(data) > 32768 || json.Unmarshal(data, &original) != nil || expected.NodeRevision < original.Intent.NodeRevision {
				return errors.New("invalid selected certificate revision")
			}
			expected.NodeRevision = original.Intent.NodeRevision
		}
		r, p, err := readRequest(tx, expected)
		if err != nil {
			return err
		}
		b := tx.Bucket(issuedCertificates)
		if b == nil {
			return errors.New("issued certificate is missing")
		}
		chain, err := canonicalChain(b.Get([]byte(expected.RequestID)))
		if err != nil {
			return err
		}
		verified, err := verifyIssued(r, p, chain, roots, now)
		if err != nil {
			return err
		}
		if verified.CSRHash != csrHash || verified.Fingerprint != fingerprint {
			return errors.New("certificate deployment binding does not match")
		}
		result = Material{Certificate: chain, PrivateKey: pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: r.Key}), Metadata: verified}
		return nil
	})
	if err != nil {
		return Material{}, err
	}
	return result, nil
}
