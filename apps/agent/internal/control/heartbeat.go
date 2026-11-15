package control

import (
	"crypto/rand"
	"errors"
	"fmt"
	"palsproxy/agent/internal/hoststats"
	"regexp"
	"sync"
	"time"
)

const maxSafeInteger uint64 = 9007199254740991

var versionPattern = regexp.MustCompile(`^[a-zA-Z0-9.+_-]{1,80}$`)

type Heartbeat struct {
	Resources       *hoststats.Sample `json:"resources,omitempty"`
	BootID          string            `json:"boot_id"`
	Sequence        uint64            `json:"sequence"`
	SampledAt       string            `json:"sampled_at"`
	AgentVersion    string            `json:"agent_version"`
	AppliedRevision uint64            `json:"applied_revision"`
	CoreState       string            `json:"core_state"`
}

type Reporter struct {
	resources *hoststats.Sampler
	mu        sync.Mutex
	bootID    string
	version   string
	sequence  uint64
}

func NewReporter(version string) (*Reporter, error) {
	if !versionPattern.MatchString(version) {
		return nil, errors.New("invalid agent version")
	}
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return nil, errors.New("unable to create process identity")
	}
	id[6] = (id[6] & 0x0f) | 0x40
	id[8] = (id[8] & 0x3f) | 0x80
	return &Reporter{resources: hoststats.New(), version: version, bootID: fmt.Sprintf("%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])}, nil
}

// Retry the returned report unchanged. Only new samples advance the sequence.
func (r *Reporter) Sample(now time.Time, appliedRevision uint64, coreState string) (Heartbeat, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	switch coreState {
	case "not_configured", "starting", "running", "stopped", "failed", "unknown":
	default:
		return Heartbeat{}, errors.New("invalid core state")
	}
	if now.Year() < 1 || now.Year() > 9999 || appliedRevision > maxSafeInteger || r.sequence >= maxSafeInteger {
		return Heartbeat{}, errors.New("heartbeat exceeds contract limits")
	}
	resources := r.resources.Sample(now)
	r.sequence++
	return Heartbeat{Resources: &resources, BootID: r.bootID, Sequence: r.sequence, SampledAt: now.UTC().Format(time.RFC3339Nano), AgentVersion: r.version, AppliedRevision: appliedRevision, CoreState: coreState}, nil
}
