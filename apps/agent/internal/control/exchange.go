package control

import (
	"context"
	"encoding/json"
	"errors"
	"palsproxy/agent/internal/nodeconfig"
)

func (p *Panel) Exchange(ctx context.Context, machine string, heartbeat Heartbeat, presence *Presence) (nodeconfig.Snapshot, string, error) {
	body, err := json.Marshal(struct {
		Heartbeat Heartbeat `json:"heartbeat"`
		Presence  *Presence `json:"presence,omitempty"`
	}{heartbeat, presence})
	if err != nil {
		return nodeconfig.Snapshot{}, "", err
	}
	data, headers, err := p.agentRequestWithHeaders(ctx, "POST", "/exchange", body, nodeconfig.MaxBytes+8192)
	if err != nil {
		p.hintsMu.Lock()
		p.hints = nil
		p.hintsMu.Unlock()

		return nodeconfig.Snapshot{}, "", err
	}
	var reply struct {
		Accepted       *bool           `json:"accepted"`
		PresenceStatus string          `json:"presence_status"`
		Configuration  json.RawMessage `json:"configuration"`
		Tasks          *taskHints      `json:"tasks"`
	}
	invalid := func() (nodeconfig.Snapshot, string, error) {
		p.hintsMu.Lock()
		p.hints = nil
		p.hintsMu.Unlock()
		return nodeconfig.Snapshot{}, "", errors.New("invalid control exchange")
	}
	if strictAgentJSON(data, &reply) != nil || reply.Accepted == nil || reply.Tasks == nil || reply.Tasks.CertificateRequests == nil || reply.Tasks.IssuedCertificates == nil {
		return invalid()
	}
	snapshot, err := nodeconfig.Parse(reply.Configuration, machine)
	if err != nil {
		return invalid()
	}
	if presence == nil {
		if reply.PresenceStatus != "not_reported" {
			return invalid()
		}
	} else {
		switch reply.PresenceStatus {
		case "accepted":
			if !*reply.Accepted || snapshot.Revision != heartbeat.AppliedRevision {
				return invalid()
			}
		case "configuration_changed":
			if !*reply.Accepted || snapshot.Revision == heartbeat.AppliedRevision {
				return invalid()
			}
		case "ignored":
			if *reply.Accepted {
				return invalid()
			}
		default:
			return invalid()
		}
	}
	if !*reply.Accepted {
		return invalid()
	}
	p.storeTaskHints(reply.Tasks, machine)
	if hint := headers.Get(logQueryHeader); hint != "" && len(hint) <= 512 {
		select {
		case p.diagnostics <- hint:
		default:
		}
	}
	return snapshot, headers.Get("PalsProxy-Agent-Version"), nil
}
