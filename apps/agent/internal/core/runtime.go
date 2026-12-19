package core

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
)

// Runtime owns one node listener. Replacement deliberately stops the old core:
// a failed new configuration must not silently restore revoked credentials.
// Replacements interrupt connections and reset core counters; the caller must
// capture usage before applying and record a new counter epoch afterwards.
type Runtime struct {
	mu               sync.Mutex
	instance         *Instance
	desired, applied uint64
	state            string
	epoch            string
	members          []string
	counterNames     map[string]string
	baseline         map[string]MemberUsage
}

type State struct {
	DesiredRevision uint64
	AppliedRevision uint64
	CoreState       string
}

func (r *Runtime) State() State {
	r.mu.Lock()
	defer r.mu.Unlock()
	state := r.state
	if state == "" {
		state = "not_configured"
	}
	return State{r.desired, r.applied, state}
}

// Apply serializes updates. Replayed/stale revisions are rejected; callers can
// inspect State to acknowledge an already applied revision without restarting.
// A failed revision may be retried; it never advances AppliedRevision.
func (r *Runtime) Apply(revision uint64, input Trojan) error {
	return r.apply(revision, input.Members, nil, func() (*Instance, error) { return StartTrojan(input) })
}

func (r *Runtime) ApplyVLESS(revision uint64, input VLESS) error {
	return r.apply(revision, input.Members, nil, func() (*Instance, error) { return StartVLESS(input) })
}

func (r *Runtime) ApplyVMess(revision uint64, input VMess) error {
	return r.apply(revision, input.Members, nil, func() (*Instance, error) { return StartVMess(input) })
}

func (r *Runtime) ApplyShadowsocks(revision uint64, input Shadowsocks) error {
	return r.apply(revision, input.Members, nil, func() (*Instance, error) { return StartShadowsocks(input) })
}

func (r *Runtime) apply(revision uint64, members []Member, counterNames map[string]string, start func() (*Instance, error)) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if revision == 0 || revision < r.desired || revision <= r.applied {
		return errors.New("stale or already applied node revision")
	}
	r.desired = revision
	if r.instance != nil {
		if err := r.instance.Close(); err != nil {
			r.state = "failed"
			return errors.New("unable to stop previous proxy core")
		}
		r.instance = nil
	}
	r.state = "starting"
	var epochBytes [16]byte
	if _, err := rand.Read(epochBytes[:]); err != nil {
		r.state = "failed"
		return errors.New("unable to create counter epoch")
	}
	instance, err := start()
	if err != nil {
		r.state = "failed"
		return err
	}
	r.instance, r.applied, r.state = instance, revision, "running"
	r.epoch = hex.EncodeToString(epochBytes[:])
	r.baseline = nil
	r.counterNames = counterNames
	r.members = make([]string, len(members))
	for i, member := range members {
		r.members[i] = member.ID
	}
	return nil
}

func (r *Runtime) Close() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.instance != nil {
		if err := r.instance.Close(); err != nil {
			r.state = "failed"
			return errors.New("unable to stop proxy core")
		}
		r.instance = nil
	}
	r.state = "stopped"
	return nil
}

// ApplyHTTP keeps member accounting independent of Basic usernames and probes.
func (r *Runtime) ApplyHTTP(revision uint64, input HTTP) error {
	members := make([]Member, len(input.Accounts))
	for index, account := range input.Accounts {
		members[index] = Member{ID: account.ID, Password: account.Password}
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartHTTP(input) })
}

func (r *Runtime) ApplyShadowsocks2022(revision uint64, input Shadowsocks2022) error {
	return r.apply(revision, input.Members, nil, func() (*Instance, error) { return StartShadowsocks2022(input) })
}

func (r *Runtime) ApplySOCKS(revision uint64, input SOCKS) error {
	members := make([]Member, len(input.Accounts))
	for index, account := range input.Accounts {
		members[index] = Member{ID: account.ID, Password: account.Password}
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartSOCKS(input) })
}

func (r *Runtime) ApplyAnyTLS(revision uint64, input AnyTLS) error {
	return r.apply(revision, input.Transport.Members, nil, func() (*Instance, error) { return StartAnyTLS(input) })
}

func (r *Runtime) ApplyHysteria(revision uint64, input Hysteria) error {
	return r.apply(revision, input.Transport.Members, nil, func() (*Instance, error) { return StartHysteria(input) })
}

func (r *Runtime) ApplyHysteria2(revision uint64, input Hysteria2) error {
	return r.apply(revision, input.Transport.Members, nil, func() (*Instance, error) { return StartHysteria2(input) })
}
func (r *Runtime) ApplyTUIC(revision uint64, input TUIC) error {
	members := make([]Member, len(input.Accounts))
	for index, account := range input.Accounts {
		members[index] = Member{ID: account.ID, Password: account.Password}
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartTUIC(input) })
}
