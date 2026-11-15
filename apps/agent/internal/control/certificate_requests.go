package control

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"

	"palsproxy/agent/internal/certrequest"
)

// CertificateRequests reads only currently authorized preparations. It does not
// create keys or infer that a certificate was issued or deployed.
func (p *Panel) CertificateRequests(ctx context.Context, machine string) ([]certrequest.Intent, error) {
	return p.certificateTasks(ctx, machine, "/certificate-tasks")
}
func (p *Panel) certificateTasks(ctx context.Context, machine, path string) ([]certrequest.Intent, error) {
	kind := "certificate_requests"
	if path == "/issued-certificates" {
		kind = "issued_certificates"
	}
	if p.taskIdle(kind, machine) {
		return []certrequest.Intent{}, nil
	}
	data, err := p.agentRequest(ctx, http.MethodGet, path, nil, 128*1024)
	if err != nil {
		return nil, err
	}
	var response struct {
		MachineID string               `json:"machine_id"`
		Items     []certrequest.Intent `json:"items"`
	}
	if strictAgentJSON(data, &response) != nil || response.MachineID != machine || response.Items == nil || len(response.Items) > 100 {
		return nil, errors.New("invalid certificate task response")
	}
	requests, nodes := map[string]bool{}, map[string]bool{}
	for _, item := range response.Items {
		if certrequest.ValidateIntent(item) != nil || item.MachineID != machine || requests[item.RequestID] || nodes[item.NodeID] {
			return nil, errors.New("invalid certificate task response")
		}
		requests[item.RequestID] = true
		nodes[item.NodeID] = true
	}
	return response.Items, nil
}
func (p *Panel) SendCertificateRequest(ctx context.Context, request certrequest.Public) error {
	if certrequest.ValidateIntent(request.Intent) != nil || len(request.CSR) == 0 || len(request.CSR) > 24576 || !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(request.SHA256) {
		return errors.New("invalid certificate signing request")
	}
	body, err := json.Marshal(request)
	if err != nil {
		return errors.New("invalid certificate signing request")
	}
	data, err := p.agentRequest(ctx, http.MethodPost, "/certificate-requests", body, 4096)
	if err != nil {
		return err
	}
	var ack struct {
		RequestID string `json:"request_id"`
		State     string `json:"state"`
		SHA256    string `json:"csr_sha256"`
	}
	if strictAgentJSON(data, &ack) != nil || ack.RequestID != request.RequestID || ack.SHA256 != request.SHA256 || ack.State != "csr_ready" {
		return errors.New("invalid certificate request acknowledgement")
	}
	return nil
}
