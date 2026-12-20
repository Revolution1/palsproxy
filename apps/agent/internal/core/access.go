package core

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"math"
	"reflect"
	"sort"
	"sync"
	"time"

	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/usage"
)

// A session belongs to the authenticated access identity, never to a device
// address. Registration and retirement share a lock to fence racing handshakes.
type accessSessions struct {
	mu      sync.Mutex
	retired bool
	active  map[*accessSession]struct{}
}

type accessSession struct {
	close func()
	done  chan struct{}
}

func (s *accessSessions) register(stop func()) (func(), bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.retired {
		return nil, false
	}
	if s.active == nil {
		s.active = make(map[*accessSession]struct{})
	}
	session := &accessSession{stop, make(chan struct{})}
	s.active[session] = struct{}{}
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.active, session)
		close(session.done)
	}, true
}

func (s *accessSessions) retire(ctx context.Context) error {
	s.mu.Lock()
	s.retired = true
	active := make([]*accessSession, 0, len(s.active))
	for session := range s.active {
		active = append(active, session)
	}
	s.mu.Unlock()
	for _, session := range active {
		session.close()
	}
	for _, session := range active {
		select {
		case <-session.done:
		case <-ctx.Done():
			return errors.New("access session shutdown pending")
		}
	}
	return nil
}

// A new epoch starts at the exact cumulative sample sealed for the old
// roster. Surviving accounts retain live sockets and kernel counters.
func (r *Runtime) changeAccess(revision uint64, old, next []nodeconfig.Member, persist func(Usage) error) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance == nil || r.instance.changeUsers == nil || r.state != "running" || revision < r.applied {
		return errors.New("access update unavailable")
	}
	var epoch [16]byte
	if _, err := rand.Read(epoch[:]); err != nil {
		return err
	}
	err := r.instance.changeUsers(old, next, func() error {
		raw, err := r.rawUsage()
		if err != nil {
			return err
		}
		tail, err := r.sinceBaseline(raw)
		if err != nil {
			return err
		}
		if persist != nil {
			if err := persist(tail); err != nil {
				return err
			}
		}
		if r.instance.accountProxy != nil || r.instance.muxServer != nil {
			// Library counters are replaced when the credential changes.
			kept := map[string]nodeconfig.Member{}
			for _, m := range old {
				kept[m.ID] = m
			}
			for _, m := range next {
				if !reflect.DeepEqual(kept[m.ID], m) {
					delete(kept, m.ID)
				}
			}
			for i, m := range raw.Members {
				if _, ok := kept[m.MemberID]; !ok {
					raw.Members[i] = MemberUsage{MemberID: m.MemberID}
				}
			}
		}
		r.baseline = map[string]MemberUsage{}
		for _, m := range raw.Members {
			r.baseline[m.MemberID] = m
		}
		r.members = make([]string, 0, len(next))
		for _, m := range next {
			r.members = append(r.members, m.ID)
			// Xray keeps stats across removal and re-admission within a live core.
			if _, kept := r.baseline[m.ID]; !kept && r.instance.accountProxy == nil && r.instance.muxServer == nil {
				r.baseline[m.ID] = r.xrayBaseline(m.ID)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	r.epoch = hex.EncodeToString(epoch[:])
	r.applied, r.desired = revision, revision
	return nil
}

func accessKey(m nodeconfig.Member) string {
	if m.Username != "" {
		return m.Username
	}
	return m.ID
}

// Remove eligibility under the registry lock, then wait outside the lock:
// a multiplexed connection may need to look up the registry as it exits.
func (s *accountProxyServer) updateAccess(old, next []nodeconfig.Member, cut func() error, update func([]nodeconfig.Member, []nodeconfig.Member) error) error {
	oldByID := map[string]nodeconfig.Member{}
	nextByID := map[string]nodeconfig.Member{}
	for _, m := range old {
		oldByID[m.ID] = m
	}
	for _, m := range next {
		nextByID[m.ID] = m
	}
	var removed, added []nodeconfig.Member
	for _, m := range old {
		if !reflect.DeepEqual(nextByID[m.ID], m) {
			removed = append(removed, m)
		}
	}
	for _, m := range next {
		if !reflect.DeepEqual(oldByID[m.ID], m) {
			added = append(added, m)
		}
	}
	ctx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
	defer cancel()
	for _, m := range removed {
		counter := s.account(accessKey(m))
		if counter == nil || counter.probe != nil {
			return errors.New("missing access identity")
		}
		if err := counter.sessions.retire(ctx); err != nil {
			return err
		}
	}
	if err := cut(); err != nil {
		return err
	}
	s.probeMu.Lock()
	defer s.probeMu.Unlock()
	for _, m := range removed {
		delete(s.accounts, accessKey(m))
	}
	for _, m := range added {
		name := accessKey(m)
		if s.accounts[name] != nil || s.probes[name] != nil {
			return errors.New("duplicate access identity")
		}
		s.accounts[name] = &memberProxyCounter{id: m.ID, peers: make(map[string]int)}
	}
	return update(removed, added)
}

// Keep the full member roster for the presence protocol. Use the maximum
// distinct IP count per access as a lower bound, never add overlapping IPs.
func accountUsage(raw Usage, owners map[string][]string) (Usage, error) {
	if owners == nil {
		return raw, nil
	}
	counters := make(map[string]MemberUsage, len(raw.Members))
	for _, m := range raw.Members {
		counters[m.MemberID] = m
	}
	raw.Members = make([]MemberUsage, 0, len(owners))
	for owner, ids := range owners {
		aggregate := MemberUsage{MemberID: owner}
		for _, id := range ids {
			m, ok := counters[id]
			if !ok || m.UploadBytes > math.MaxInt64-aggregate.UploadBytes || m.DownloadBytes > math.MaxInt64-aggregate.DownloadBytes {
				return Usage{}, errors.New("invalid access counters")
			}
			delete(counters, id)
			aggregate.UploadBytes += m.UploadBytes
			aggregate.DownloadBytes += m.DownloadBytes
			aggregate.ActiveIPs = max(aggregate.ActiveIPs, m.ActiveIPs)
			raw.Accesses = append(raw.Accesses, usage.Access{MemberID: owner, AccessID: id, UploadBytes: m.UploadBytes, DownloadBytes: m.DownloadBytes})
		}
		raw.Members = append(raw.Members, aggregate)
	}
	if len(counters) != 0 {
		return Usage{}, errors.New("unmapped access counters")
	}
	sort.Slice(raw.Members, func(i, j int) bool { return raw.Members[i].MemberID < raw.Members[j].MemberID })
	sort.Slice(raw.Accesses, func(i, j int) bool { return raw.Accesses[i].AccessID < raw.Accesses[j].AccessID })
	return raw, nil
}

// Rotate counters at the same cumulative sample that is committed to the
// queue. No listener or live authentication session needs to change.
func (f *Fleet) cutNode(id string, r *Runtime, boundary time.Time, persist func(string, Usage) error) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	var epoch [16]byte
	if _, err := rand.Read(epoch[:]); err != nil {
		return err
	}
	raw, err := r.rawUsage()
	if err != nil {
		return err
	}
	tail, err := r.sinceBaseline(raw)
	if err != nil {
		return err
	}
	tail, err = accountUsage(tail, f.appliedNodes[id].AccessOwners)
	if err != nil {
		return err
	}
	tail.ControlRevision = f.meterRevision
	if !boundary.IsZero() {
		tail.SampledAt = boundary.Add(-time.Nanosecond)
	}
	if persist != nil {
		if err := persist(id, tail); err != nil {
			return err
		}
	}
	r.baseline = map[string]MemberUsage{}
	for _, m := range raw.Members {
		r.baseline[m.MemberID] = m
	}
	r.epoch = hex.EncodeToString(epoch[:])
	return nil
}

func (f *Fleet) NextBoundary() time.Time {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.boundaries) == 0 {
		return time.Time{}
	}
	return time.Unix(f.boundaries[0], 0)
}

func (f *Fleet) SealDue(now time.Time, persist func(string, Usage) error) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.boundaries) == 0 || now.Unix() < f.boundaries[0] {
		return nil
	}
	deadline := time.Unix(f.boundaries[0], 0)
	for id, r := range f.nodes {
		if len(f.appliedNodes[id].AccessOwners) > 0 {
			if err := f.cutNode(id, r, deadline, persist); err != nil {
				return err
			}
		}
	}
	for len(f.boundaries) > 0 && now.Unix() >= f.boundaries[0] {
		f.boundaries = f.boundaries[1:]
	}
	return nil
}
