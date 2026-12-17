package update

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"github.com/coreos/go-systemd/v22/daemon"
	"palsproxy/agent/internal/control"
)

const (
	startup          = 45 * time.Second
	observation      = 70 * time.Second
	fallbackInterval = 10 * time.Minute
)

func notify(message string) error {
	if ok, err := daemon.SdNotify(false, message); err != nil || !ok {
		return errors.New("systemd notification failed")
	}
	return nil
}

// Run owns the service PID. Only an explicit auto-update unit is allowed to
// exchange the process image. A standalone managed process never switches.
func Run(ctx context.Context, config, origin, version string, reporter *control.Reporter, serve func(context.Context) error) error {
	u, err := control.Origin(origin, false)
	if err != nil || !filepath.IsAbs(config) {
		return errors.New("invalid update configuration")
	}
	watchdog, err := daemon.SdWatchdogEnabled(false)
	if err != nil || watchdog < startup || os.Getenv("NOTIFY_SOCKET") == "" {
		return errors.New("automatic updates require systemd watchdog")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	client := control.Client()
	client.Timeout = 2 * time.Minute
	defer client.CloseIdleConnections()
	m := manager{dir: filepath.Join(filepath.Dir(config), "releases"), config: config, origin: u.String(), client: client}
	s, err := m.load(exe, version)
	if err != nil {
		return err
	}
	next, err := m.run(ctx, s, reporter, serve, watchdog, notify)
	if err != nil || next == nil {
		return err
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	// Renew the external deadline immediately before exec. A hung program
	// cannot renew it until the first applied heartbeat has been accepted.
	if err = notify(daemon.SdNotifyWatchdog); err != nil {
		return err
	}
	path := m.path(*next)
	return syscall.Exec(path, []string{path, "managed", "--auto-update", "--config", config}, os.Environ())
}

func report(r *control.Reporter, status control.UpdateStatus, restored bool) {
	if status.Code == "" {
		return
	}
	r.Update(status)
	if !restored || status.Code != "update_installed" {
		fmt.Fprintln(os.Stderr, status.Code)
		r.Log(control.AgentLog{Code: status.Code})
	}
}

func (m *manager) run(parent context.Context, s state, r *control.Reporter, serve func(context.Context) error, watchdog time.Duration, send func(string) error) (*build, error) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	hints := make(chan string, 1)
	r.OnApplied = func(v string) {
		select {
		case hints <- v:
		case <-ctx.Done():
		}
	}
	report(r, s.lastUpdate(), true)
	done := make(chan struct{})
	var serviceErr error
	go func() { serviceErr = serve(ctx); close(done) }()
	next, err := m.watch(ctx, s, r, hints, done, watchdog, send)
	cancel()
	// Stop listeners and flush/close the usage queue before replacing the image.
	// A stopped runtime must never be mistaken for an installation success.
	<-done
	if err != nil {
		return nil, err
	}
	if next == nil || serviceErr != nil && serviceErr != context.Canceled {
		return nil, serviceErr
	}
	return next, nil
}

func (m *manager) watch(ctx context.Context, s state, r *control.Reporter, hints <-chan string, done <-chan struct{}, watchdog time.Duration, send func(string) error) (*build, error) {
	deadline := time.NewTimer(startup)
	defer deadline.Stop()
	pulse := time.NewTicker(watchdog / 3)
	defer pulse.Stop()
	fallback := time.NewTimer(fallbackInterval)
	defer fallback.Stop()
	ready, reconfirmed := false, false
	type result struct {
		next *build
		err  error
	}
	var staged chan result
	for {
		var hint string
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-done:
			return nil, nil
		case <-deadline.C:
			if !ready {
				return nil, errors.New("Agent startup timed out")
			}
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			select {
			case <-done:
				return nil, nil
			default:
			}
			if !reconfirmed {
				return nil, errors.New("Agent trial lost panel confirmation")
			}
			if err := m.confirm(&s); err != nil {
				return nil, err
			}
			report(r, s.lastUpdate(), false)
			continue
		case <-pulse.C:
			if ready {
				if err := send(daemon.SdNotifyWatchdog); err != nil {
					return nil, err
				}
			}
			continue
		case hint = <-hints:
			if !ready {
				if err := send(daemon.SdNotifyReady + "\n" + daemon.SdNotifyWatchdog); err != nil {
					return nil, err
				}
				ready = true
				deadline.Stop()
				if s.Trial {
					deadline.Reset(observation)
				}
			} else {
				reconfirmed = true
			}
			fallback.Reset(fallbackInterval)
			if !validVersion(hint) || !(release{Version: hint}).newerThan(s) {
				continue
			}
		case <-fallback.C:
			fallback.Reset(fallbackInterval)
		case res := <-staged:
			staged = nil
			if res.err != nil {
				report(r, control.UpdateStatus{Code: "update_stage_failed", At: time.Now().Unix()}, false)
				continue
			}
			if res.next == nil {
				continue
			}
			if err := m.save(*res.next, time.Now().Unix()); err != nil {
				report(r, control.UpdateStatus{Code: "update_stage_failed", Version: res.next.Version, At: time.Now().Unix()}, false)
				continue
			}
			return res.next, nil
		}
		if staged != nil || s.Trial {
			continue
		}
		staged = make(chan result, 1)
		go func(s state, ch chan result) {
			next, err := m.prepare(ctx, s, hint)
			ch <- result{next, err}
		}(s, staged)
	}
}
