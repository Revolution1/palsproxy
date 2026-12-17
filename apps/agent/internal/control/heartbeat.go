package control

import (
	"crypto/rand"
	"errors"
	"fmt"
	"palsproxy/agent/internal/diagnostics"
	"palsproxy/agent/internal/hoststats"
	"regexp"
	"slices"
	"sync"
	"time"
)

const maxSafeInteger uint64 = 9007199254740991

var versionPattern = regexp.MustCompile(`^[a-zA-Z0-9.+_-]{1,80}$`)

type Heartbeat struct {
	LastUpdate      *UpdateStatus     `json:"last_update,omitempty"`
	AutoUpdate      bool              `json:"auto_update,omitempty"`
	Logs            []AgentLog        `json:"logs,omitempty"`
	Resources       *hoststats.Sample `json:"resources,omitempty"`
	BootID          string            `json:"boot_id"`
	Sequence        uint64            `json:"sequence"`
	SampledAt       string            `json:"sampled_at"`
	AgentVersion    string            `json:"agent_version"`
	AppliedRevision uint64            `json:"applied_revision"`
	CoreState       string            `json:"core_state"`
}

type Reporter struct {
	// Set once before starting managed workers.
	OnApplied  func(agentVersion string)
	local      *diagnostics.Store
	resources  *hoststats.Sampler
	mu         sync.Mutex
	bootID     string
	version    string
	sequence   uint64
	logs       []AgentLog
	lastUpdate *UpdateStatus
}

// Only fixed event codes and numeric context leave the process. Never attach
// exception text, request data, addresses or output from the proxy engines.
type AgentLog struct {
	At       int64  `json:"at"`
	Code     string `json:"code"`
	Revision uint64 `json:"revision,omitempty"`
	Status   int    `json:"status,omitempty"`
}

// Preserve the last update even after it scrolls out of the event tail.
type UpdateStatus struct {
	Detail  string `json:"detail,omitempty"`
	At      int64  `json:"at"`
	Code    string `json:"code"`
	Version string `json:"version,omitempty"`
}

func (r *Reporter) Update(status UpdateStatus) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.lastUpdate = &status
}

const maxLogs = 12

func (r *Reporter) AttachLocal(store *diagnostics.Store) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.local = store
	// The updater may have announced a trial or rollback before serve started.
	for _, entry := range r.logs {
		r.recordLocal(entry, "")
	}
}
func (r *Reporter) recordLocal(e AgentLog, reason string) {
	r.local.Record(diagnostics.Event{Code: e.Code, Revision: e.Revision, Status: e.Status, Reason: reason})
}
func (r *Reporter) Retry(code string, request *RequestError) {
	reason := ""
	if request.Interrupted {
		reason = "interrupted"
	} else if request.Status == 0 {
		reason = "network"
	}
	r.log(AgentLog{Code: code, Status: request.Status}, reason)
}
func (r *Reporter) Log(entry AgentLog) { r.log(entry, "") }
func (r *Reporter) log(entry AgentLog, reason string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	entry.At = time.Now().Unix()
	r.recordLocal(entry, reason)
	// Repeated successful polls should not push useful diagnostics out.
	if n := len(r.logs); n > 0 {
		last := &r.logs[n-1]
		if last.Code == entry.Code && last.Revision == entry.Revision && last.Status == entry.Status {
			*last = entry
			return
		}
	}
	if len(r.logs) == maxLogs {
		r.logs = r.logs[:copy(r.logs, r.logs[1:])]
	}
	r.logs = append(r.logs, entry)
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
	return Heartbeat{LastUpdate: r.lastUpdate, AutoUpdate: r.OnApplied != nil, Logs: slices.Clone(r.logs), Resources: &resources, BootID: r.bootID, Sequence: r.sequence, SampledAt: now.UTC().Format(time.RFC3339Nano), AgentVersion: r.version, AppliedRevision: appliedRevision, CoreState: coreState}, nil
}
