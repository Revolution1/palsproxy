// Package acmeissuer adapts ACME for a controlled issuer, not a node credential.
// Callers own durable operation claims and current domain authorization.
package acmeissuer

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"

	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/certrequest"
)

const StagingDirectory = "https://acme-staging-v02.api.letsencrypt.org/directory"

var (
	ErrInput       = errors.New("invalid ACME input")
	ErrUnavailable = errors.New("ACME operation unavailable")
	// ErrCreateUnknown must never trigger a fresh create automatically. Even an
	// invalid response can follow a successful CA mutation. Keep the durable claim.
	ErrCreateUnknown = errors.New("ACME order creation outcome unknown")
	ErrOrder         = errors.New("ACME order does not match request")
)

type Orders struct {
	client *acme.Client
	origin *url.URL
}

// NewStaging requires an already registered, durably stored account. It never
// registers an account, accepts terms, enables production, or reads node keys.
func NewStaging(key crypto.Signer, accountURL string) (*Orders, error) {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	return newOrders(StagingDirectory, key, accountURL, transport)
}

func newOrders(directory string, key crypto.Signer, accountURL string, transport http.RoundTripper) (*Orders, error) {
	if accountURL == "" {
		return nil, ErrInput
	}
	return newClient(directory, key, accountURL, transport)
}

func newClient(directory string, key crypto.Signer, accountURL string, transport http.RoundTripper) (*Orders, error) {
	origin, err := url.Parse(directory)
	if err != nil || origin.Scheme != "https" || origin.Host == "" || origin.User != nil || origin.RawQuery != "" || origin.Fragment != "" || key == nil || transport == nil {
		return nil, ErrInput
	}
	// Keep account keys on the supported P-256 path; no implicit library fallback.
	pub, ok := key.Public().(*ecdsa.PublicKey)
	if !ok || pub == nil || pub.Curve != elliptic.P256() || pub.X == nil || pub.Y == nil || !pub.Curve.IsOnCurve(pub.X, pub.Y) {
		return nil, ErrInput
	}
	out := &Orders{origin: origin}
	if accountURL != "" && !out.allowed(accountURL) {
		return nil, ErrInput
	}
	out.client = &acme.Client{
		Key: key, KID: acme.KeyID(accountURL), DirectoryURL: directory,
		HTTPClient:   &http.Client{Timeout: 20 * time.Second, Transport: &boundedTransport{origin: out, next: transport}, CheckRedirect: func(*http.Request, []*http.Request) error { return ErrUnavailable }},
		RetryBackoff: func(int, *http.Request, *http.Response) time.Duration { return 0 },
		UserAgent:    "PalsProxy ACME issuer",
	}
	return out, nil
}

func (o *Orders) allowed(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == o.origin.Scheme && u.Host == o.origin.Host && u.User == nil && u.Fragment == "" && u.RawQuery == "" && u.Path != "" && u.Opaque == ""
}

type boundedTransport struct {
	origin *Orders
	next   http.RoundTripper
}

func (t *boundedTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if !t.origin.allowed(req.URL.String()) {
		return nil, ErrUnavailable
	}
	res, err := t.next.RoundTrip(req)
	if err != nil {
		return nil, ErrUnavailable
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1024*1024+1))
	if err != nil || len(body) > 1024*1024 {
		return nil, ErrUnavailable
	}
	res.Body = io.NopCloser(bytes.NewReader(body))
	return res, nil
}

// CreateOnce sends at most one newOrder POST. The caller must persist its
// one-time claim BEFORE calling this method; it provides no cross-call idempotency.
func (o *Orders) CreateOnce(ctx context.Context, intent certrequest.Intent) (*acme.Order, error) {
	if certrequest.ValidateIntent(intent) != nil {
		return nil, ErrInput
	}
	order, err := o.client.AuthorizeOrder(ctx, []acme.AuthzID{{Type: "dns", Value: intent.ServerName}})
	if err != nil || o.validate(order, intent.ServerName) != nil {
		return nil, ErrCreateUnknown
	}
	return order, nil
}

// Read only retrieves a previously persisted order URL; it never creates one.
func (o *Orders) Read(ctx context.Context, intent certrequest.Intent, orderURL string) (*acme.Order, error) {
	if certrequest.ValidateIntent(intent) != nil || !o.allowed(orderURL) {
		return nil, ErrInput
	}
	order, err := o.client.GetOrder(ctx, orderURL)
	if err != nil {
		return nil, ErrUnavailable
	}
	if order.URI == "" {
		order.URI = orderURL
	}
	if order.URI != orderURL || o.validate(order, intent.ServerName) != nil {
		return nil, ErrOrder
	}
	return order, nil
}

func (o *Orders) validate(order *acme.Order, name string) error {
	if order == nil || !o.allowed(order.URI) || !o.allowed(order.FinalizeURL) || len(order.Identifiers) != 1 || order.Identifiers[0].Type != "dns" || order.Identifiers[0].Value != name || len(order.AuthzURLs) > 16 {
		return ErrOrder
	}
	switch order.Status {
	case acme.StatusPending, acme.StatusReady, acme.StatusProcessing, acme.StatusValid, acme.StatusInvalid:
	default:
		return ErrOrder
	}
	if order.Status == acme.StatusValid && order.CertURL == "" {
		return ErrOrder
	}
	if order.CertURL != "" && !o.allowed(order.CertURL) {
		return ErrOrder
	}
	for _, u := range order.AuthzURLs {
		if !o.allowed(u) {
			return ErrOrder
		}
	}
	// Do not expose CA-controlled error text to logs or API responses.
	order.Error = nil
	return nil
}
