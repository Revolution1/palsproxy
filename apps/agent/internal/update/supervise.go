package update

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"palsproxy/agent/internal/control"
)

type build struct {
	Slot, Version string
}

// The active slot always points to a confirmed build. A crash during a trial
// leaves the prior build selected, and the failed version quarantined.
type state struct {
	Active    build
	Blocked   string
	UpdatedAt int64
}

func (s state) lastUpdate() control.UpdateStatus {
	if s.UpdatedAt == 0 {
		return control.UpdateStatus{}
	}
	if s.Blocked != "" {
		return control.UpdateStatus{Code: "update_rolled_back", Version: s.Blocked, At: s.UpdatedAt}
	}
	return control.UpdateStatus{Code: "update_installed", Version: s.Active.Version, At: s.UpdatedAt}
}

func event(code, version string) control.UpdateStatus {
	return control.UpdateStatus{Code: code, Version: version, At: time.Now().Unix()}
}

type manager struct {
	dir, config, origin string
	client              *http.Client
	timeout, grace      time.Duration
	retryVersion        string
	retryAfter          time.Time
}

func (m *manager) path(b build) string {
	switch b.Slot {
	case "seed":
		return filepath.Join(filepath.Dir(m.config), "palsproxy-agent")
	case "previous":
		return filepath.Join(filepath.Dir(m.config), "palsproxy-previous")
	case "a", "b":
		return filepath.Join(m.dir, b.Slot)
	}
	return ""
}

func (m *manager) save(s state) error {
	data, err := json.Marshal(s)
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
	if err = os.Rename(f.Name(), filepath.Join(m.dir, "state.json")); err != nil {
		return err
	}
	if dir, err := os.Open(m.dir); err == nil {
		_ = dir.Sync()
		_ = dir.Close()
	}
	return nil
}

type child struct {
	cmd      *exec.Cmd
	done     chan struct{}
	ready    chan struct{}
	versions chan string
	input    io.WriteCloser
}

// AppliedNotifier runs on the managed sync loop. The first byte confirms
// readiness once. Each accepted sync then supplies one line, empty if the
// panel has no bundled release. Only version numbers cross the pipe.
func AppliedNotifier(pipe io.Writer) func(string) {
	prefix := "\x01"
	return func(version string) {
		if !validVersion(version) {
			version = ""
		}
		_, _ = io.WriteString(pipe, prefix+version+"\n")
		prefix = ""
	}
}

func (m *manager) start(b build, status control.UpdateStatus) (*child, error) {
	cmd := exec.Command(m.path(b), "managed", "--config", m.config)
	payload, _ := json.Marshal(status)
	cmd.Env = append(os.Environ(), "PALSPROXY_SUPERVISED=1", "PALSPROXY_UPDATE_EVENT="+string(payload))
	cmd.Stderr = os.Stderr
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	read, write, err := os.Pipe()
	if err != nil {
		input.Close()
		return nil, err
	}
	defer write.Close()
	cmd.ExtraFiles = []*os.File{write}
	if err = cmd.Start(); err != nil {
		read.Close()
		input.Close()
		return nil, err
	}
	c := &child{cmd: cmd, done: make(chan struct{}), ready: make(chan struct{}), versions: make(chan string), input: input}
	go func() {
		defer read.Close()
		var ack [1]byte
		if _, err := io.ReadFull(read, ack[:]); err != nil || ack[0] != 1 {
			return
		}
		close(c.ready)
		lines := bufio.NewScanner(read)
		lines.Buffer(make([]byte, 64), 64)
		for lines.Scan() {
			select {
			case c.versions <- lines.Text():
			case <-c.done:
				return
			}
		}
	}()
	go func() { _ = cmd.Wait(); close(c.done) }()
	return c, nil
}

func (c *child) stop() {
	if c == nil {
		return
	}
	select {
	case <-c.done:
		return
	default:
	}
	_ = c.cmd.Process.Signal(os.Interrupt)
	select {
	case <-c.done:
	case <-time.After(10 * time.Second):
		_ = c.cmd.Process.Kill()
		<-c.done
	}
}

func (c *child) event(status control.UpdateStatus) {
	fmt.Fprintln(os.Stderr, status.Code)
	select {
	case <-c.ready:
		_ = json.NewEncoder(c.input).Encode(status)
	default:
		// A pre-supervisor fallback has no update pipe reader.
	}
}

func (m *manager) trial(ctx context.Context, next build) *child {
	c, err := m.start(next, event("update_trial", next.Version))
	if err != nil {
		return nil
	}
	select {
	case <-c.ready:
		// The candidate already serves traffic while we watch for early exits.
		select {
		case <-time.After(m.grace):
			select {
			case <-c.done:
				return nil
			default:
				return c
			}
		case <-c.done:
		case <-ctx.Done():
		}
	case <-c.done:
	case <-ctx.Done():
	case <-time.After(m.timeout):
	}
	c.stop()
	return nil
}

// switchTo never runs two managed processes against the same identity, ports
// or usage database. Failure to persist the selection also restores the old slot.
func (m *manager) switchTo(ctx context.Context, s *state, old *child, next build) (*child, error) {
	pending := state{Active: s.Active, Blocked: next.Version, UpdatedAt: time.Now().Unix()}
	if err := m.save(pending); err != nil {
		if old != nil {
			old.event(event("update_stage_failed", next.Version))
			return old, nil
		}
		return m.start(s.Active, event("update_stage_failed", next.Version))
	}
	*s = pending
	old.stop()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	c := m.trial(ctx, next)
	if c != nil {
		confirmed := state{Active: next, UpdatedAt: time.Now().Unix()}
		if m.save(confirmed) == nil {
			*s = confirmed
			c.event(s.lastUpdate())
			return c, nil
		}
		c.stop()
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	fmt.Fprintln(os.Stderr, "update_rolled_back")
	return m.start(s.Active, s.lastUpdate())
}

func Run(ctx context.Context, config, origin, version string) error {
	u, err := control.Origin(origin, false)
	if err != nil || !filepath.IsAbs(config) || !validVersion(version) {
		return errors.New("invalid update configuration")
	}
	client := control.Client()
	client.Timeout = 2 * time.Minute
	defer client.CloseIdleConnections()
	m := manager{
		dir: filepath.Join(filepath.Dir(config), "updates"), config: config, origin: u.String(), client: client,
		timeout: 45 * time.Second, grace: 70 * time.Second,
	}
	return m.run(ctx, build{Slot: "seed", Version: version})
}

func (m *manager) run(ctx context.Context, seed build) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	s := state{Active: seed}
	data, err := os.ReadFile(filepath.Join(m.dir, "state.json"))
	if err == nil {
		if json.Unmarshal(data, &s) != nil || m.path(s.Active) == "" ||
			(s.Active.Slot != "previous" && !validVersion(s.Active.Version)) ||
			(s.Blocked != "" && !validVersion(s.Blocked)) {
			return errors.New("invalid update state")
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	var current *child
	previous := build{Slot: "previous"}
	if _, statErr := os.Stat(m.path(previous)); os.IsNotExist(err) && statErr == nil {
		// First activation on an existing installation. Keep the original Agent.
		s.Active = previous
		current, err = m.switchTo(ctx, &s, nil, seed)
	} else {
		current, err = m.start(s.Active, s.lastUpdate())
	}
	if err != nil {
		return err
	}
	return m.watch(ctx, s, current)
}

func (m *manager) watch(ctx context.Context, s state, current *child) error {
	defer func() { current.stop() }()
	// Healthy exchanges postpone the fallback indefinitely, including on a
	// panel-only deployment. An outage must not strand the updater forever.
	const fallbackInterval = 10 * time.Minute
	fallback := time.NewTimer(fallbackInterval)
	defer fallback.Stop()
	type result struct {
		next *build
		err  error
	}
	var staged chan result
	for {
		var hint string
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-current.done:
			return errors.New("managed Agent exited")
		case hint = <-current.versions:
			fallback.Reset(fallbackInterval)
			if !validVersion(hint) || !(release{Version: hint}).newerThan(s) {
				continue
			}
		case <-fallback.C:
			fallback.Reset(fallbackInterval)
		case r := <-staged:
			staged = nil
			if r.err != nil {
				current.event(event("update_stage_failed", ""))
				continue
			}
			if r.next == nil {
				continue
			}
			var err error
			current, err = m.switchTo(ctx, &s, current, *r.next)
			if err != nil {
				return err
			}
			fallback.Reset(fallbackInterval)
			continue
		}
		if staged != nil {
			continue
		}
		staged = make(chan result, 1)
		go func(s state, ch chan result) {
			next, err := m.prepare(ctx, s, hint)
			ch <- result{next, err}
		}(s, staged)
	}
}
