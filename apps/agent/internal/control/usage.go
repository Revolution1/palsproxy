package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"palsproxy/agent/internal/usage"
)

// SendUsage returns the exact committed ID for Queue.DeliverOne. A replayed
// acknowledgement is equally valid; malformed or mismatched ACKs retain data.
func (p *Panel) SendUsage(ctx context.Context, batch usage.Batch) (string, error) {
	data, err := usage.Encode(batch)
	if err != nil {
		return "", err
	}
	if len(data) > 384*1024 {
		return "", errors.New("usage payload exceeds limit")
	}
	data, err = p.agentRequest(ctx, http.MethodPost, "/usage", data, 4096)
	if err != nil {
		return "", err
	}
	var ack struct {
		ID       string `json:"batch_id"`
		Replayed *bool  `json:"replayed"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&ack) != nil || decoder.Decode(new(any)) != io.EOF || ack.ID != batch.ID || ack.Replayed == nil {
		return "", errors.New("invalid usage acknowledgement")
	}
	return ack.ID, nil
}
