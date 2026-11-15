package managed

import (
	"errors"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"time"
)

// Sample the currently applied fleet before asking for its next configuration.
func currentObservation(reporter *control.Reporter, fleet *core.Fleet) (control.Heartbeat, *control.Presence, error) {
	state := fleet.State()
	h, err := reporter.Sample(time.Now(), state.AppliedRevision, state.CoreState)
	if err != nil {
		return h, nil, err
	}
	if state.CoreState != "running" {
		return h, nil, nil
	}
	samples, err := fleet.Samples()
	if err != nil {
		return h, nil, err
	}
	p, err := control.PresenceSnapshot(h, samples, time.Now())
	if err != nil {
		return h, nil, err
	}
	certificates := fleet.AppliedCertificates()
	used := 0
	for i := range p.Nodes {
		if metadata, ok := certificates[p.Nodes[i].ID]; ok {
			copy := metadata
			p.Nodes[i].Certificate = &copy
			used++
		}
	}
	if used != len(certificates) {
		return h, nil, errors.New("applied certificate observations are inconsistent")
	}
	return h, &p, nil
}
