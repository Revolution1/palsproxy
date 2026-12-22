package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
)

type Enrollment struct {
	MachineID string `json:"machine_id"`
	Replayed  bool   `json:"replayed"`
}

// The caller must persist identity before sending: retries submit the same credential.
func Enroll(ctx context.Context, identity Identity, token string, allowLocalHTTP bool) (Enrollment, error) {
	u, err := Origin(identity.PanelOrigin, allowLocalHTTP)
	if err != nil {
		return Enrollment{}, err
	}
	if !regexp.MustCompile(`^pe_[A-Za-z0-9_-]{64}$`).MatchString(token) || !regexp.MustCompile(`^pm_[a-f0-9]{64}$`).MatchString(identity.MachineToken) {
		return Enrollment{}, errors.New("invalid enrollment credentials")
	}
	u.Path = "/api/v1/agent/enroll"
	body, _ := json.Marshal(map[string]string{"machine_token": identity.MachineToken})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, u.String(), bytes.NewReader(body))
	if err != nil {
		return Enrollment{}, errors.New("invalid enrollment request")
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", "application/json")
	client := Client()
	defer client.CloseIdleConnections()
	response, err := client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return Enrollment{}, ctx.Err()
		}
		return Enrollment{}, errors.New("enrollment request failed; retry with the same identity directory")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return Enrollment{}, errors.New("enrollment rejected; check token validity and panel access")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil || len(data) > 4096 {
		return Enrollment{}, errors.New("invalid enrollment acknowledgment")
	}
	var ack struct {
		MachineID string `json:"machine_id"`
		Replayed  *bool  `json:"replayed"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&ack) != nil || ack.Replayed == nil || !regexp.MustCompile(`^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`).MatchString(ack.MachineID) || decoder.Decode(new(any)) != io.EOF {
		return Enrollment{}, errors.New("invalid enrollment acknowledgment")
	}
	return Enrollment{MachineID: ack.MachineID, Replayed: *ack.Replayed}, nil
}
