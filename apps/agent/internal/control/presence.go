package control

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"palsproxy/agent/internal/usage"
)

type PresenceMember struct {
	ID        string `json:"member_id"`
	ActiveIPs int    `json:"active_ips"`
}
type PresenceNode struct {
	Certificate *CertificateMetadata `json:"certificate,omitempty"`
	ID          string               `json:"node_id"`
	Revision    uint64               `json:"revision"`
	Members     []PresenceMember     `json:"members"`
}
type Presence struct {
	BootID          string         `json:"boot_id"`
	Sequence        uint64         `json:"sequence"`
	AppliedRevision uint64         `json:"applied_revision"`
	SampledAt       string         `json:"sampled_at"`
	Coverage        string         `json:"coverage"`
	Nodes           []PresenceNode `json:"nodes"`
}

// PresenceSnapshot uses the oldest actual sample time, never the time a delayed
// heartbeat was acknowledged. It is ephemeral and must never enter the queue.
func PresenceSnapshot(h Heartbeat, samples map[string]usage.Sample, now time.Time) (Presence, error) {
	invalid := errors.New("invalid presence snapshot")
	oldest, err := time.Parse(time.RFC3339Nano, h.SampledAt)
	if err != nil || uuid.Validate(h.BootID) != nil || h.CoreState != "running" || h.Sequence == 0 || h.Sequence > maxSafeInteger || h.AppliedRevision > maxSafeInteger || len(samples) > 100 {
		return Presence{}, invalid
	}
	p := Presence{h.BootID, h.Sequence, h.AppliedRevision, "", "core_excludes_loopback", make([]PresenceNode, 0, len(samples))}
	for id, s := range samples {
		if uuid.Validate(id) != nil || s.Revision == 0 || s.Revision > h.AppliedRevision || s.OnlineCoverage != p.Coverage || s.SampledAt.IsZero() || s.SampledAt.After(now) || now.Sub(s.SampledAt) > 90*time.Second || len(s.Members) > 1000 {
			return Presence{}, invalid
		}
		if s.SampledAt.Before(oldest) {
			oldest = s.SampledAt
		}
		n := PresenceNode{ID: id, Revision: s.Revision, Members: make([]PresenceMember, 0, len(s.Members))}
		seen := map[string]bool{}
		for _, m := range s.Members {
			if uuid.Validate(m.MemberID) != nil || seen[m.MemberID] || m.ActiveIPs < 0 || uint64(m.ActiveIPs) > maxSafeInteger {
				return Presence{}, invalid
			}
			seen[m.MemberID] = true
			n.Members = append(n.Members, PresenceMember{m.MemberID, m.ActiveIPs})
		}
		sort.Slice(n.Members, func(i, j int) bool { return n.Members[i].ID < n.Members[j].ID })
		p.Nodes = append(p.Nodes, n)
	}
	if oldest.After(now) || now.Sub(oldest) > 90*time.Second {
		return Presence{}, invalid
	}
	sort.Slice(p.Nodes, func(i, j int) bool { return p.Nodes[i].ID < p.Nodes[j].ID })
	p.SampledAt = oldest.UTC().Format(time.RFC3339Nano)
	return p, nil
}

func (p *Panel) SendPresence(ctx context.Context, report Presence) error {
	data, err := json.Marshal(report)
	if err != nil || len(data) > 16*1024*1024 {
		return errors.New("invalid presence payload")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimSuffix(p.endpoint, "/heartbeat")+"/presence", bytes.NewReader(data))
	if err != nil {
		return errors.New("invalid presence request")
	}
	request.Header.Set("Authorization", "Bearer "+p.token)
	request.Header.Set("Content-Type", "application/json")
	response, err := p.client.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return &RequestError{Retryable: true}
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return &RequestError{Status: response.StatusCode, Retryable: response.StatusCode == 409 || response.StatusCode == 429 || response.StatusCode >= 500}
	}
	data, err = io.ReadAll(io.LimitReader(response.Body, 4097))
	if err != nil || len(data) > 4096 {
		return errors.New("invalid presence acknowledgement")
	}
	var ack struct {
		OK bool `json:"ok"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&ack) != nil || decoder.Decode(new(any)) != io.EOF || !ack.OK {
		return errors.New("invalid presence acknowledgement")
	}
	return nil
}
