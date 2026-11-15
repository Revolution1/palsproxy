package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"palsproxy/agent/internal/usage"
)

// SendUsage returns the exact committed ID for Queue.DeliverOne. A replayed
// acknowledgement is equally valid; malformed or mismatched ACKs retain data.
func (p *Panel) SendUsage(ctx context.Context, batch usage.Batch) (string, error) {
	data, err := usage.Encode(batch)
	if err != nil {
		return "", err
	}
	if len(data) > 256*1024 {
		return "", errors.New("usage payload exceeds limit")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimSuffix(p.endpoint, "/heartbeat")+"/usage", bytes.NewReader(data))
	if err != nil {
		return "", errors.New("invalid usage request")
	}
	request.Header.Set("Authorization", "Bearer "+p.token)
	request.Header.Set("Content-Type", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", &RequestError{Retryable: true}
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return "", &RequestError{Status: response.StatusCode, Retryable: response.StatusCode == 429 || response.StatusCode >= 500}
	}
	data, err = io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil || len(data) > 4096 {
		return "", errors.New("invalid usage acknowledgement")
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
