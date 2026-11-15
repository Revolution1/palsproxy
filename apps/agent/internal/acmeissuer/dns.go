package acmeissuer

import (
	"context"
	"encoding/base64"
	"errors"
	"time"

	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/certrequest"
)

var (
	ErrAuthorization    = errors.New("ACME DNS authorization does not match request")
	ErrChallengeChanged = errors.New("ACME DNS challenge changed")
	ErrChallengeUnknown = errors.New("ACME DNS challenge submission outcome unknown")
)

// DNSProof is an exact snapshot for the caller's durable TXT operation. It is
// neither permission to write DNS nor proof that the TXT is publicly visible.
// Only authorization_state=valid means the CA accepted domain control.
type DNSProof struct {
	certrequest.Intent
	OrderURL           string `json:"order_url"`
	AuthorizationURL   string `json:"authorization_url"`
	AuthorizationState string `json:"authorization_state"`
	ChallengeURL       string `json:"challenge_url,omitempty"`
	ChallengeState     string `json:"challenge_state,omitempty"`
	Name               string `json:"name,omitempty"`
	Value              string `json:"value,omitempty"`
}

// ReadDNS refreshes the original order before following its authorization.
// It performs no DNS writes, challenge acceptance or implicit polling.
func (o *Orders) ReadDNS(ctx context.Context, intent certrequest.Intent, orderURL string) (DNSProof, error) {
	proof, _, err := o.readDNS(ctx, intent, orderURL)
	return proof, err
}

func (o *Orders) readDNS(ctx context.Context, intent certrequest.Intent, orderURL string) (DNSProof, *acme.Challenge, error) {
	empty := DNSProof{}
	if len("_acme-challenge."+intent.ServerName) > 253 {
		return empty, nil, ErrInput
	}
	order, auth, err := o.readAuthorization(ctx, intent, orderURL)
	if err != nil {
		return empty, nil, err
	}
	if order.Status == acme.StatusInvalid || (!order.Expires.IsZero() && !order.Expires.After(time.Now())) || (!auth.Expires.IsZero() && !auth.Expires.After(time.Now())) {
		return empty, nil, ErrAuthorization
	}
	proof := DNSProof{Intent: intent, OrderURL: orderURL, AuthorizationURL: auth.URI, AuthorizationState: auth.Status}
	if auth.Status == acme.StatusValid {
		return proof, nil, nil
	}
	if auth.Status != acme.StatusPending || order.Status != acme.StatusPending || len(auth.Challenges) > 16 {
		return empty, nil, ErrAuthorization
	}
	var selected *acme.Challenge
	for _, candidate := range auth.Challenges {
		if candidate == nil || candidate.Type != "dns-01" {
			continue
		}
		if selected != nil {
			return empty, nil, ErrAuthorization
		}
		selected = candidate
	}
	if selected == nil || !o.allowed(selected.URI) || selected.Error != nil || len(selected.Token) > 512 {
		return empty, nil, ErrAuthorization
	}
	token, err := base64.RawURLEncoding.DecodeString(selected.Token)
	if err != nil || len(token) < 16 || base64.RawURLEncoding.EncodeToString(token) != selected.Token {
		return empty, nil, ErrAuthorization
	}
	switch selected.Status {
	case acme.StatusPending, acme.StatusProcessing, acme.StatusValid:
	default:
		return empty, nil, ErrAuthorization
	}
	value, err := o.client.DNS01ChallengeRecord(selected.Token)
	if err != nil {
		return empty, nil, ErrUnavailable
	}
	proof.ChallengeURL = selected.URI
	proof.ChallengeState = selected.Status
	proof.Name = "_acme-challenge." + intent.ServerName
	proof.Value = value
	return proof, selected, nil
}

// AcceptDNSOnce requires the caller to have durably claimed this submission and
// verified current grants plus exact TXT visibility. The fresh CA snapshot must
// match the persisted proof; no automatic resubmission or TXT cleanup occurs.
func (o *Orders) AcceptDNSOnce(ctx context.Context, expected DNSProof) (string, error) {
	return o.acceptDNSOnce(ctx, expected, nil)
}
func (o *Orders) acceptDNSOnce(ctx context.Context, expected DNSProof, beforeSubmit func() error) (string, error) {
	if expected.AuthorizationState != acme.StatusPending || expected.ChallengeState != acme.StatusPending {
		return "", ErrInput
	}
	current, challenge, err := o.readDNS(ctx, expected.Intent, expected.OrderURL)
	if err != nil {
		return "", err
	}
	if current != expected || challenge == nil {
		return "", ErrChallengeChanged
	}
	if beforeSubmit != nil {
		if err := beforeSubmit(); err != nil {
			return "", err
		}
	}
	accepted, err := o.client.Accept(ctx, &acme.Challenge{Type: "dns-01", URI: challenge.URI, Token: challenge.Token})
	if err != nil || accepted == nil || accepted.URI != challenge.URI || accepted.Type != "dns-01" || accepted.Token != challenge.Token || accepted.Error != nil {
		return "", ErrChallengeUnknown
	}
	switch accepted.Status {
	case acme.StatusPending, acme.StatusProcessing, acme.StatusValid:
		return accepted.Status, nil
	default:
		return "", ErrChallengeUnknown
	}
}

// Shared identity checks; status and expiry interpretation belongs to the caller.
func (o *Orders) readAuthorization(ctx context.Context, intent certrequest.Intent, orderURL string) (*acme.Order, *acme.Authorization, error) {
	order, err := o.Read(ctx, intent, orderURL)
	if err != nil {
		return nil, nil, err
	}
	if len(order.AuthzURLs) != 1 {
		return nil, nil, ErrAuthorization
	}
	auth, err := o.client.GetAuthorization(ctx, order.AuthzURLs[0])
	if err != nil {
		return nil, nil, ErrUnavailable
	}
	if auth.URI != order.AuthzURLs[0] || auth.Wildcard || auth.Identifier.Type != "dns" || auth.Identifier.Value != intent.ServerName {
		return nil, nil, ErrAuthorization
	}
	return order, auth, nil
}
