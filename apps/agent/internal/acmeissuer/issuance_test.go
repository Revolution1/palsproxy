package acmeissuer

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net/http"
	"palsproxy/agent/internal/certrequest"
	"testing"
	"time"
)

type issuanceFixture struct {
	*fixture
	input          certrequest.Public
	roots          *x509.CertPool
	chain          [][]byte
	state, outcome string
	finalizes      int
}

func newIssuanceFixture(t *testing.T) *issuanceFixture {
	t.Helper()
	f := &issuanceFixture{fixture: setup(t, ""), state: "ready"}
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	csr, _ := x509.CreateCertificateRequest(rand.Reader, &x509.CertificateRequest{DNSNames: []string{testIntent().ServerName}}, key)
	hash := sha256.Sum256(csr)
	f.input = certrequest.Public{Intent: testIntent(), CSR: string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE REQUEST", Bytes: csr})), SHA256: hex.EncodeToString(hash[:])}
	caKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	now := time.Now()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour)}
	caDER, _ := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	ca, _ = x509.ParseCertificate(caDER)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{f.input.ServerName}, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, NotBefore: now.Add(-time.Minute), NotAfter: now.Add(30 * time.Minute)}
	leafDER, _ := x509.CreateCertificate(rand.Reader, leaf, ca, &key.PublicKey, caKey)
	f.chain = [][]byte{leafDER, caDER}
	f.roots = x509.NewCertPool()
	f.roots.AddCert(ca)
	bounded := f.orders.client.HTTPClient.Transport.(*boundedTransport)
	next := bounded.next
	bounded.next = dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		var body []byte
		base := f.server.URL
		switch r.URL.Path {
		case "/authz/1":
			body, _ = json.Marshal(map[string]any{"status": "valid", "identifier": map[string]string{"type": "dns", "value": f.input.ServerName}})
		case "/finalize/1", "/order/1":
			if r.URL.Path == "/finalize/1" {
				f.finalizes++
				var jws struct{ Payload string }
				json.NewDecoder(r.Body).Decode(&jws)
				payload, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
				var request struct{ CSR string }
				json.Unmarshal(payload, &request)
				submitted, _ := base64.RawURLEncoding.DecodeString(request.CSR)
				if !bytes.Equal(submitted, csr) {
					t.Error("finalize changed original CSR")
				}
				f.state = "valid"
				if f.outcome == "lost" {
					return nil, errors.New("response lost")
				}
			}
			name := f.input.ServerName
			if f.outcome == "wrong-order" {
				name = "other.example.invalid"
			}
			body, _ = json.Marshal(map[string]any{"status": f.state, "identifiers": []map[string]string{{"type": "dns", "value": name}}, "authorizations": []string{base + "/authz/1"}, "finalize": base + "/finalize/1", "certificate": base + "/cert/1"})
		case "/cert/1":
			for _, der := range f.chain {
				body = append(body, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})...)
			}
		default:
			return next.RoundTrip(r)
		}
		return &http.Response{StatusCode: 200, Header: http.Header{"Location": []string{base + "/order/1"}, "Replay-Nonce": []string{"nonce-test"}}, Body: io.NopCloser(bytes.NewReader(body)), Request: r}, nil
	})
	return f
}
func TestFinalizeAndRecoverUseOriginalCSRAndOrder(t *testing.T) {
	for _, mode := range []string{"", "lost"} {
		t.Run(mode, func(t *testing.T) {
			f := newIssuanceFixture(t)
			f.outcome = mode
			claims := 0
			result, err := f.orders.FinalizeOnce(context.Background(), f.input, f.server.URL+"/order/1", f.roots, func() error { claims++; return nil })
			if mode == "lost" {
				if !errors.Is(err, ErrFinalizeUnknown) {
					t.Fatal(err)
				}
			} else if err != nil || result.CSRHash != f.input.SHA256 || result.ChainPEM == "" {
				t.Fatalf("%+v %v", result, err)
			}
			recovered, err := f.orders.FetchIssued(context.Background(), f.input, f.server.URL+"/order/1", f.roots)
			if err != nil || recovered.Fingerprint == "" || f.finalizes != 1 || claims != 1 {
				t.Fatalf("%+v %v %d %d", recovered, err, f.finalizes, claims)
			}
			if _, err = f.orders.FinalizeOnce(context.Background(), f.input, f.server.URL+"/order/1", f.roots, func() error { claims++; return nil }); !errors.Is(err, ErrOrder) || claims != 1 || f.finalizes != 1 {
				t.Fatal("completed order was resubmitted", err)
			}
		})
	}
}
func TestFinalizationChecksBeforeMutationAndRejectsUntrustedResults(t *testing.T) {
	for _, mode := range []string{"pending", "wrong-order", "denied", "invalid-csr"} {
		t.Run(mode, func(t *testing.T) {
			f := newIssuanceFixture(t)
			if mode == "pending" {
				f.state = "pending"
			}
			if mode == "wrong-order" {
				f.outcome = mode
			}
			if mode == "invalid-csr" {
				f.input.SHA256 = "bad"
			}
			_, err := f.orders.FinalizeOnce(context.Background(), f.input, f.server.URL+"/order/1", f.roots, func() error { return errors.New("claim denied") })
			if err == nil || f.finalizes != 0 {
				t.Fatal("invalid request submitted", err)
			}
		})
	}
	f := newIssuanceFixture(t)
	f.state = "valid"
	if _, err := f.orders.FetchIssued(context.Background(), f.input, f.server.URL+"/order/1", x509.NewCertPool()); !errors.Is(err, ErrCertificate) {
		t.Fatal("untrusted chain accepted", err)
	}
	other := newIssuanceFixture(t)
	if _, err := f.orders.checkedChain(other.input, f.server.URL+"/order/1", f.server.URL+"/cert/1", f.chain, f.roots, time.Now()); !errors.Is(err, ErrCertificate) {
		t.Fatal("wrong CSR key accepted", err)
	}
	if _, err := f.orders.checkedChain(f.input, f.server.URL+"/order/1", f.server.URL+"/cert/1", append(f.chain, f.chain[1]), f.roots, time.Now()); !errors.Is(err, ErrCertificate) {
		t.Fatal("duplicate chain accepted", err)
	}
	if _, err := f.orders.checkedChain(f.input, f.server.URL+"/order/1", f.server.URL+"/cert/1", f.chain, f.roots, time.Now().Add(time.Hour)); !errors.Is(err, ErrCertificate) {
		t.Fatal("expired chain accepted", err)
	}
}
