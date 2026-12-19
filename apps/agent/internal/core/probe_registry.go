package core

import (
	"crypto/rand"
	"errors"
	"github.com/sagernet/sing/common/auth"
	"palsproxy/agent/internal/probeidentity"
	"time"
)

// InstallProbe updates only diagnostic authentication. It preserves the listener,
// ordinary sessions, configuration revision and member accounting epoch.
func (r *Runtime) InstallProbe(revision uint64, profile probeidentity.Profile) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance == nil || r.state != "running" || r.applied != revision || r.instance.probeRegistry() == nil {
		return errors.New("probe runtime unavailable")
	}
	return r.instance.probeRegistry().installProbe(profile)
}
func (s *accountProxyServer) installProbe(profile probeidentity.Profile) error {
	now := time.Now()
	if err := profile.Validate(now); err != nil {
		return err
	}
	if !profile.Active(now) {
		return errors.New("probe identity expired")
	}
	s.probeMu.Lock()
	defer s.probeMu.Unlock()
	s.pruneProbeReceipts(now)
	if _, retired := s.retiredProbes[profile.ID]; retired {
		return errors.New("probe identity retired")
	}
	if len(s.retiredProbes) >= 2000 {
		return errors.New("probe receipt capacity reached")
	}
	for username, counter := range s.accounts {
		if username == profile.Username || counter.id == profile.ID || (s.configuredAuthenticator != nil && s.configuredAuthenticator.Verify(username, profile.Password)) {
			return errors.New("probe identity overlaps configured account")
		}
	}
	for username, counter := range s.probes {
		if counter.id == profile.ID || username == profile.Username {
			if counter.probe.Equal(profile) {
				if counter.probeRevoked.Load() {
					return errors.New("probe identity revoked")
				}
				return nil
			}
			return errors.New("probe identity conflict")
		}
	}
	// Keep completed samples until the control plane can acknowledge persistence.
	if len(s.probes) >= 100 {
		return errors.New("probe sample capacity reached")
	}
	if s.probes == nil {
		s.probes = make(map[string]*memberProxyCounter)
	}
	s.probes[profile.Username] = &memberProxyCounter{id: profile.ID, probe: &profile}
	s.rebuildProbeAuthenticator()
	if s.installProbeUser != nil {
		if err := s.installProbeUser(profile); err != nil {
			delete(s.probes, profile.Username)
			s.rebuildProbeAuthenticator()
			return err
		}
	}
	return nil
}

// Multiplexed transports authenticate once, then open streams long after the
// handshake. Give the library a local name tied to this exact counter. An
// unchanged user keeps that name across refreshes. Rotating the password or
// re-admitting the same access ID creates a new counter and invalidates even
// idle connections. Called before listening or while holding probeMu.
func (s *accountProxyServer) transportNames(names []string) []string {
	users := make(map[string]*memberProxyCounter, len(names))
	result := make([]string, len(names))
	for i, name := range names {
		counter := s.accounts[name]
		if counter == nil {
			counter = s.probes[name]
		}
		if counter == nil {
			continue
		}
		if counter.transportID == "" {
			counter.transportID = "transport:" + rand.Text()
		}
		result[i] = counter.transportID
		users[counter.transportID] = counter
	}
	s.transportUsers = users
	return result
}

func (s *accountProxyServer) account(username string) *memberProxyCounter {
	s.probeMu.RLock()
	defer s.probeMu.RUnlock()
	if counter := s.transportUsers[username]; counter != nil {
		return counter
	}
	if counter := s.accounts[username]; counter != nil {
		return counter
	}
	return s.probes[username]
}
func (h *accountProxyForwarder) verifyProbe(username, password string) bool {
	s := h.server
	s.probeMu.RLock()
	defer s.probeMu.RUnlock()
	counter := s.probes[username]
	return counter != nil && !counter.probeRevoked.Load() && counter.probe.Active(time.Now()) && s.probeAuthenticator != nil && s.probeAuthenticator.Verify(username, password)
}
func (r *Runtime) RevokeProbe(id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance == nil || r.instance.probeRegistry() == nil {
		return nil
	}
	s := r.instance.probeRegistry()
	s.probeMu.RLock()
	defer s.probeMu.RUnlock()
	for _, accounts := range []map[string]*memberProxyCounter{s.accounts, s.probes} {
		for _, counter := range accounts {
			if counter.probe != nil && counter.id == id {
				counter.mu.Lock()
				counter.probeRevoked.Store(true)
				cancel := counter.probeCancel
				counter.mu.Unlock()
				if cancel != nil {
					cancel()
				}
				if s.removeProbeUser != nil {
					return s.removeProbeUser(counter.probe.Username)
				}
				return nil
			}
		}
	}
	return nil
}
func (f *Fleet) InstallProbe(nodeID string, revision uint64, profile probeidentity.Profile) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	node := f.nodes[nodeID]
	if node == nil {
		return errors.New("probe node unavailable")
	}
	return node.InstallProbe(revision, profile)
}
func (f *Fleet) RevokeProbe(nodeID, id string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	node := f.nodes[nodeID]
	if node == nil {
		return nil
	}
	return node.RevokeProbe(id)
}

// AcknowledgeProbe releases a terminal sample only after the caller has persisted
// these exact cumulative counters. A short tombstone rejects delayed installation.
func (r *Runtime) AcknowledgeProbe(revision uint64, sample ProbeTraffic) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance == nil || r.applied != revision || r.instance.probeRegistry() == nil {
		return errors.New("probe runtime unavailable")
	}
	s := r.instance.probeRegistry()
	s.probeMu.Lock()
	defer s.probeMu.Unlock()
	s.pruneProbeReceipts(time.Now())
	for username, counter := range s.probes {
		if counter.id == sample.ID {
			counter.mu.Lock()
			defer counter.mu.Unlock()
			if (!counter.probeRevoked.Load() && counter.probe.Active(time.Now())) || counter.probeCancel != nil || counter.upload.Load() != sample.Upload || counter.download.Load() != sample.Download {
				return errors.New("probe sample is not final")
			}
			if s.retiredProbes == nil {
				s.retiredProbes = make(map[string]time.Time)
			}
			if len(s.retiredProbes) >= 2000 {
				return errors.New("probe receipt capacity reached")
			}
			s.retiredProbes[sample.ID] = time.Now().Add(24 * time.Hour)
			delete(s.probes, username)
			s.rebuildProbeAuthenticator()
			return nil
		}
	}
	return nil
}
func (f *Fleet) ProbeSamples() (map[string]ProbeSample, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	result := make(map[string]ProbeSample, len(f.nodes))
	for id, node := range f.nodes {
		sample, err := node.ProbeUsage()
		if err != nil {
			return nil, err
		}
		result[id] = sample
	}
	return result, nil
}
func (f *Fleet) AcknowledgeProbe(nodeID string, revision uint64, sample ProbeTraffic) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	node := f.nodes[nodeID]
	if node == nil {
		return errors.New("probe node unavailable")
	}
	return node.AcknowledgeProbe(revision, sample)
}

func (s *accountProxyServer) rebuildProbeAuthenticator() {
	users := make([]auth.User, 0, len(s.probes))
	for username, counter := range s.probes {
		users = append(users, auth.User{Username: username, Password: counter.probe.Password})
	}
	s.probeAuthenticator = auth.NewAuthenticator(users)
}
func (s *accountProxyServer) pruneProbeReceipts(now time.Time) {
	for id, until := range s.retiredProbes {
		if !now.Before(until) {
			delete(s.retiredProbes, id)
		}
	}
}

func (i *Instance) probeRegistry() *accountProxyServer {
	if i.accountProxy != nil {
		if i.accountProxy.configuredAuthenticator == nil && i.accountProxy.installProbeUser == nil {
			return nil
		}
		return i.accountProxy
	}
	return i.probeServer
}
