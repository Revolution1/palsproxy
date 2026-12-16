package update

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"palsproxy/agent/internal/control"
)

type manager struct {
	dir, config, origin string
	client              *http.Client
	retryVersion        string
	retryAfter          time.Time
}

type build struct{ Slot, Version string }
type state struct {
	Active    build
	Blocked   string
	Trial     bool
	UpdatedAt int64
}

// current is the only boot decision. The attempt records what was tried,
// never what systemd should execute.
type attempt struct {
	Build build
	At    int64
}

func (m *manager) path(b build) string { return filepath.Join(m.dir, b.Slot) }

func (m *manager) load(executable, version string) (state, error) {
	current, err := os.Readlink(filepath.Join(m.dir, "current"))
	if err != nil || (current != "a" && current != "b") {
		return state{}, errors.New("invalid confirmed slot")
	}
	active := build{Slot: filepath.Base(executable), Version: version}
	if (active.Slot != "a" && active.Slot != "b") || m.path(active) != executable || !validVersion(version) {
		return state{}, errors.New("invalid running slot")
	}
	s := state{Active: active, Trial: active.Slot != current}
	data, err := os.ReadFile(filepath.Join(m.dir, "attempt.json"))
	if os.IsNotExist(err) && !s.Trial {
		return s, nil
	}
	var a attempt
	if err != nil || json.Unmarshal(data, &a) != nil || (a.Build.Slot != "a" && a.Build.Slot != "b") || !validVersion(a.Build.Version) || a.At <= 0 {
		return state{}, errors.New("invalid update attempt")
	}
	if a.Build.Slot == active.Slot {
		if a.Build != active {
			return state{}, errors.New("running version differs from attempted release")
		}
	} else if s.Trial {
		return state{}, errors.New("unrecorded trial")
	} else {
		// systemd started the old link after an interrupted or failed trial.
		s.Blocked = a.Build.Version
	}
	s.UpdatedAt = a.At
	return s, nil
}

func (s state) lastUpdate() control.UpdateStatus {
	if s.UpdatedAt == 0 {
		return control.UpdateStatus{}
	}
	code, version := "update_installed", s.Active.Version
	if s.Trial {
		code = "update_trial"
	} else if s.Blocked != "" {
		code = "update_rolled_back"
		version = s.Blocked
	}
	return control.UpdateStatus{Code: code, Version: version, At: s.UpdatedAt}
}

func (m *manager) syncDir() error {
	d, err := os.Open(m.dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

func (m *manager) save(b build, at int64) error {
	data, err := json.Marshal(attempt{Build: b, At: at})
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(m.dir, ".state-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Rename(f.Name(), filepath.Join(m.dir, "attempt.json")); err != nil {
		return err
	}
	return m.syncDir()
}

// A power loss on either side of the rename leaves a bootable, complete slot.
func (m *manager) confirm(s *state) error {
	at := time.Now().Unix()
	if err := m.save(s.Active, at); err != nil {
		return err
	}
	tmp := filepath.Join(m.dir, ".next")
	if err := os.Remove(tmp); err != nil && !os.IsNotExist(err) {
		return err
	}
	if err := os.Symlink(s.Active.Slot, tmp); err != nil {
		return err
	}
	if err := os.Rename(tmp, filepath.Join(m.dir, "current")); err != nil {
		return err
	}
	s.Trial = false
	s.UpdatedAt = at
	return m.syncDir()
}
