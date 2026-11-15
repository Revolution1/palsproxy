package control

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"

	"palsproxy/agent/internal/certrequest"
)

// IssuedCertificate is untrusted transport material until the local request
// store validates its chain against the original key and operator trust roots.
type IssuedCertificate struct {
	certrequest.Intent
	CSRHash     string `json:"csr_sha256"`
	ChainPEM    string `json:"chain_pem"`
	Fingerprint string `json:"fingerprint_sha256"`
	NotBefore   string `json:"not_before"`
	NotAfter    string `json:"not_after"`
}

func (p *Panel) IssuedCertificateRequests(ctx context.Context, machine string) ([]certrequest.Intent, error) {
	return p.certificateTasks(ctx, machine, "/issued-certificates")
}
func (p *Panel) FetchIssuedCertificate(ctx context.Context, expected certrequest.Public) (IssuedCertificate, error) {
	if certrequest.ValidatePublic(expected) != nil {
		return IssuedCertificate{}, errors.New("invalid original certificate request")
	}
	raw, err := p.agentRequest(ctx, http.MethodGet, "/issued-certificates/"+expected.RequestID, nil, 2*1024*1024)
	if err != nil {
		return IssuedCertificate{}, err
	}
	var result IssuedCertificate
	if strictAgentJSON(raw, &result) != nil || result.Intent != expected.Intent || result.CSRHash != expected.SHA256 || len(result.ChainPEM) == 0 || len(result.ChainPEM) > 1024*1024 || !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(result.Fingerprint) {
		return IssuedCertificate{}, errors.New("invalid issued certificate response")
	}
	before, e1 := time.Parse(time.RFC3339, result.NotBefore)
	after, e2 := time.Parse(time.RFC3339, result.NotAfter)
	if e1 != nil || e2 != nil || !after.After(before) {
		return IssuedCertificate{}, errors.New("invalid issued certificate response")
	}
	return result, nil
}

// SendCertificateReceived acknowledges verified local storage, never deployment.
func (p *Panel) SendCertificateReceived(ctx context.Context, issued certrequest.Issued) error {
	if certrequest.ValidateIntent(issued.Intent) != nil || issued.State != "awaiting_deployment" || !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(issued.CSRHash) || !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(issued.Fingerprint) {
		return errors.New("invalid received certificate")
	}
	type receipt struct {
		RequestID   string `json:"request_id"`
		CSRHash     string `json:"csr_sha256"`
		Fingerprint string `json:"fingerprint_sha256"`
	}
	expected := receipt{issued.RequestID, issued.CSRHash, issued.Fingerprint}
	body, err := json.Marshal(expected)
	if err != nil {
		return err
	}
	raw, err := p.agentRequest(ctx, http.MethodPost, "/issued-certificates/"+issued.RequestID+"/received", body, 4096)
	if err != nil {
		return err
	}
	var ack struct {
		receipt
		State string `json:"state"`
	}
	if strictAgentJSON(raw, &ack) != nil || ack.receipt != expected || ack.State != "received" {
		return errors.New("invalid certificate received acknowledgement")
	}
	return nil
}
