package control

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"palsproxy/agent/internal/nodeconfig"
	"time"
)

type taskHints struct {
	CertificateRequests *bool `json:"certificate_requests"`
	IssuedCertificates  *bool `json:"issued_certificates"`
}

// Negative hints only suppress empty polling for 90s. They never grant authority,
// or cache node configuration.
func (p *Panel) taskIdle(kind, machine string) bool {
	p.hintsMu.Lock()
	defer p.hintsMu.Unlock()
	if p.hints == nil || !time.Now().Before(p.hintsUntil) || (machine != "" && machine != p.hintsMachine) {
		return false
	}
	if p.certificateRecoveryNeeded && (kind == "certificate_requests" || kind == "issued_certificates") {
		return false
	}
	var v *bool
	switch kind {
	case "certificate_requests":
		v = p.hints.CertificateRequests
	case "issued_certificates":
		v = p.hints.IssuedCertificates
	}
	return v != nil && !*v
}
func (p *Panel) Configuration(ctx context.Context, machine string) (nodeconfig.Snapshot, error) {
	return p.configuration(ctx, machine, "")
}
func (p *Panel) CheckCandidate(ctx context.Context, machine, version string) error {
	if version == "" {
		return errors.New("missing candidate version")
	}
	_, err := p.configuration(ctx, machine, version)
	return err
}
func (p *Panel) configuration(ctx context.Context, machine, version string) (nodeconfig.Snapshot, error) {
	headers := http.Header{}
	if version != "" {
		headers.Set("PalsProxy-Update-Candidate", version)
	}
	data, response, err := p.agentRequestWithHeaders(ctx, "GET", "/control-snapshot", nil, nodeconfig.MaxBytes+4096, headers)
	if err == nil && version != "" && response.Get("PalsProxy-Update-Candidate") != version {
		return nodeconfig.Snapshot{}, errors.New("update not admitted")
	}
	if err != nil {

		// A failed control read must not prolong an earlier negative hint.
		p.hintsMu.Lock()
		p.hints = nil
		p.hintsMu.Unlock()
		return nodeconfig.Snapshot{}, err
	}
	var reply struct {
		Configuration json.RawMessage `json:"configuration"`
		Tasks         *taskHints      `json:"tasks"`
	}
	if strictAgentJSON(data, &reply) != nil || reply.Tasks == nil || reply.Tasks.CertificateRequests == nil || reply.Tasks.IssuedCertificates == nil {
		p.hintsMu.Lock()
		p.hints = nil
		p.hintsMu.Unlock()
		return nodeconfig.Snapshot{}, errors.New("invalid control snapshot")
	}
	snapshot, err := nodeconfig.Parse(reply.Configuration, machine)
	if err != nil {
		p.hintsMu.Lock()
		p.hints = nil
		p.hintsMu.Unlock()
		return snapshot, err
	}
	p.storeTaskHints(reply.Tasks, machine)
	return snapshot, nil
}

// Missing local material overrides server receipt hints, including after restore.
func (p *Panel) CertificateRecovery(needed bool) {
	p.hintsMu.Lock()
	defer p.hintsMu.Unlock()
	if needed && !p.certificateRecoveryNeeded {
		p.wakeCertificates()
	}
	p.certificateRecoveryNeeded = needed
}

func (p *Panel) wakeCertificates() {
	select {
	case p.certificateWake <- struct{}{}:
	default:
	}
}
func (p *Panel) CertificateWake() <-chan struct{} { return p.certificateWake }
func (p *Panel) storeTaskHints(tasks *taskHints, machine string) {
	p.hintsMu.Lock()
	previous := p.hints
	wake := (*tasks.CertificateRequests && (previous == nil || !*previous.CertificateRequests)) || (*tasks.IssuedCertificates && (previous == nil || !*previous.IssuedCertificates))
	p.hints = tasks
	p.hintsMachine = machine
	p.hintsUntil = time.Now().Add(90 * time.Second)
	p.hintsMu.Unlock()
	if wake {
		p.wakeCertificates()
	}
}
