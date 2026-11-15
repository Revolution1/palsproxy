package control

import (
	"context"
	"encoding/json"
	"errors"
)

// Report sends an immediate state-change observation using the current protocol.
func (p *Panel) Report(ctx context.Context, heartbeat Heartbeat, presence *Presence) (bool, error) {
	body, err := json.Marshal(struct {
		Heartbeat Heartbeat `json:"heartbeat"`
		Presence  *Presence `json:"presence,omitempty"`
	}{heartbeat, presence})
	if err != nil {
		return false, err
	}
	data, err := p.agentRequest(ctx, "POST", "/telemetry", body, 4096)
	if err != nil {

		return false, err
	}
	var ack struct {
		Accepted *bool `json:"accepted"`
	}
	if strictAgentJSON(data, &ack) != nil || ack.Accepted == nil {
		return false, errors.New("invalid telemetry acknowledgment")
	}
	return *ack.Accepted, nil
}
