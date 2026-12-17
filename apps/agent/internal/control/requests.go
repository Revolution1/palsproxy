package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

func strictAgentJSON(data []byte, value any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(value) != nil || decoder.Decode(new(any)) != io.EOF {
		return errors.New("invalid agent response")
	}
	return nil
}
func (p *Panel) agentRequest(ctx context.Context, method, path string, body []byte, limit int64) ([]byte, error) {
	data, _, err := p.agentRequestWithHeaders(ctx, method, path, body, limit)
	return data, err
}

func (p *Panel) agentRequestWithHeaders(ctx context.Context, method, path string, body []byte, limit int64, headers ...http.Header) ([]byte, http.Header, error) {
	request, err := http.NewRequestWithContext(ctx, method, strings.TrimSuffix(p.endpoint, "/heartbeat")+path, bytes.NewReader(body))
	if err != nil {
		return nil, nil, errors.New("invalid agent request")
	}
	if len(headers) > 0 {
		request.Header = headers[0]
	}
	request.Header.Set("Authorization", "Bearer "+p.token)
	if path == "/exchange" && p.diagnostics != nil && !p.connected.Load() {
		request.Header.Set(logQueryHeader, "1")
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := p.client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		return nil, nil, &RequestError{Retryable: true}
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return nil, nil, &RequestError{Status: response.StatusCode, Retryable: response.StatusCode == 429 || response.StatusCode >= 500}
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	// Headers may arrive before a reset, truncated body or read timeout.
	// Never decode partial authority or classify it as a permanent rejection.
	if err != nil {
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		return nil, nil, &RequestError{Retryable: true, Interrupted: true}
	}
	if int64(len(data)) > limit {
		return nil, nil, errors.New("invalid agent response")
	}
	return data, response.Header, nil
}
