package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"sync"
	"time"
)

type Panel struct {
	certificateWake           chan struct{}
	certificateRecoveryNeeded bool
	hintsMu                   sync.Mutex
	hints                     *taskHints
	hintsMachine              string
	hintsUntil                time.Time
	endpoint                  string
	token                     string
	client                    *http.Client
}
type RequestError struct {
	Status    int
	Retryable bool
}

func (e *RequestError) Error() string { return "panel heartbeat request failed" }

func NewPanel(origin, token string, allowLocalHTTP bool) (*Panel, error) {
	u, err := Origin(origin, allowLocalHTTP)
	if err != nil {
		return nil, err
	}
	if !regexp.MustCompile(`^pm_[a-f0-9]{64}$`).MatchString(token) {
		return nil, errors.New("invalid machine credential")
	}
	u.Path = "/api/v1/agent/heartbeat"
	return &Panel{endpoint: u.String(), token: token, client: Client(), certificateWake: make(chan struct{}, 1)}, nil
}
func (p *Panel) Close() { p.client.CloseIdleConnections() }

// False is a valid acknowledgment for duplicate or stale samples, not an instruction to retry.
func (p *Panel) Heartbeat(ctx context.Context, report Heartbeat) (bool, error) {
	body, err := json.Marshal(report)
	if err != nil {
		return false, errors.New("invalid heartbeat")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return false, errors.New("invalid heartbeat request")
	}
	request.Header.Set("Authorization", "Bearer "+p.token)
	request.Header.Set("Content-Type", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return false, ctx.Err()
		}
		return false, &RequestError{Retryable: true}
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return false, &RequestError{Status: response.StatusCode, Retryable: response.StatusCode == 429 || response.StatusCode >= 500}
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil || len(data) > 4096 {
		return false, errors.New("invalid heartbeat acknowledgment")
	}
	var ack struct {
		Accepted *bool `json:"accepted"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err = decoder.Decode(&ack); err != nil || ack.Accepted == nil {
		return false, errors.New("invalid heartbeat acknowledgment")
	}
	if decoder.Decode(new(any)) != io.EOF {
		return false, errors.New("invalid heartbeat acknowledgment")
	}
	return *ack.Accepted, nil
}
