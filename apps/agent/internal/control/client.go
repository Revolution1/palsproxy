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
	"sync/atomic"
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
	diagnostics               chan string
	notifications             chan bool
	connected                 atomic.Bool
	rolloutConfirmed          atomic.Bool
}
type RequestError struct {
	Status      int
	Retryable   bool
	Interrupted bool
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
	data, err := p.agentRequest(ctx, http.MethodPost, "/heartbeat", body, 4096)
	if err != nil {
		return false, err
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
