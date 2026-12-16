package update

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"palsproxy/agent/internal/control"
)

func fixture(t *testing.T) (*manager, build) {
	t.Helper()
	root := t.TempDir()
	m := &manager{dir: filepath.Join(root, "updates"), config: filepath.Join(root, "managed.json"), timeout: 300 * time.Millisecond, grace: 100 * time.Millisecond}
	if err := os.Mkdir(m.dir, 0700); err != nil {
		t.Fatal(err)
	}
	seed := build{"seed", "0.1.0-rc.1"}
	if err := os.WriteFile(m.path(seed), []byte("#!/bin/sh\nexec sleep 15\n"), 0700); err != nil {
		t.Fatal(err)
	}
	return m, seed
}

func packaged(t *testing.T, script string) []byte {
	t.Helper()
	var out bytes.Buffer
	g := gzip.NewWriter(&out)
	w := tar.NewWriter(g)
	if err := w.WriteHeader(&tar.Header{Name: "palsproxy-agent", Mode: 0755, Size: int64(len(script))}); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte(script)); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := g.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func persisted(t *testing.T, m *manager) state {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(m.dir, "state.json"))
	var s state
	if err != nil || json.Unmarshal(b, &s) != nil {
		t.Fatal("missing durable update state")
	}
	return s
}

func TestVerifiedUpdate(t *testing.T) {
	m, seed := fixture(t)
	s := state{Active: seed}
	const version = "0.1.0"
	var pipe bytes.Buffer
	notify := AppliedNotifier(&pipe)
	notify(version)
	notify("invalid\n1.0.0")
	notify("0.2.0")
	pkg := packaged(t, `#!/bin/sh
case "$1" in
  version) echo 'PalsProxy Agent `+version+`'; exit ;;
  supervise) test "$2" = --check && test -f "$4"; exit ;;
esac
printf '%s' '`+pipe.String()+`' >&3
exec sleep 15
`)
	r := release{Version: version, Channel: "stable", SHA256: map[string]string{runtime.GOARCH: fmt.Sprintf("%x", sha256.Sum256(pkg))}}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "" || req.Header.Get("Cache-Control") != "no-cache" {
			t.Error("unexpected asset headers")
		}
		switch req.URL.Path {
		case "/downloads/agent/release.json":
			json.NewEncoder(w).Encode(r)
		case "/downloads/agent/palsproxy-agent-linux-" + runtime.GOARCH + ".tar.gz":
			w.Write(pkg)
		default:
			t.Error("unexpected asset")
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	m.client, m.origin = server.Client(), server.URL
	ctx := context.Background()
	old, err := m.start(seed, control.UpdateStatus{})
	if err != nil {
		t.Fatal(err)
	}
	defer old.stop()
	for _, invalid := range []struct {
		version string
		digest  string
		skip    bool
	}{
		{"0.0.9", "", true}, {version, "", false},
		{version, fmt.Sprintf("%064d", 0), false}, {"0.1.1", fmt.Sprintf("%x", sha256.Sum256(pkg)), false},
	} {
		r.Version, r.SHA256[runtime.GOARCH] = invalid.version, invalid.digest
		if next, err := m.prepare(ctx, s, ""); next != nil || (err == nil) != invalid.skip {
			t.Fatal("unexpected release decision", invalid)
		}
		select {
		case <-old.done:
			t.Fatal("staging interrupted the running version")
		default:
		}
	}
	r.Version = version
	if next, err := m.prepare(ctx, s, "0.2.0"); next != nil || err != nil {
		t.Fatal("manifest from a different deployment should not start an update")
	}
	if next, err := m.prepare(ctx, s, version); next != nil || err == nil {
		t.Fatal("candidate failed to read configuration but was staged")
	}
	if err := os.WriteFile(m.config, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if next, err := m.prepare(ctx, s, version); next != nil || err != nil {
		t.Fatal("same broken release should back off")
	}
	m.retryAfter = time.Now()
	next, err := m.prepare(ctx, s, version)
	if err != nil || next == nil {
		t.Fatal(err)
	}
	current, err := m.switchTo(ctx, &s, old, *next)
	if err != nil {
		t.Fatal(err)
	}
	defer current.stop()
	for _, expected := range []string{version, "", "0.2.0"} {
		select {
		case got := <-current.versions:
			if got != expected {
				t.Fatalf("unexpected sync version %q", got)
			}
		case <-time.After(time.Second):
			t.Fatal("missing version from managed pipe")
		}
	}
	if persisted(t, m).Active != *next || s.Active != *next || s.lastUpdate().Code != "update_installed" {
		t.Fatal("healthy release not committed")
	}
	if again, err := m.prepare(ctx, s, version); again != nil || err != nil {
		t.Fatal("reinstalled current version")
	}
}

func TestRollbackAndQuarantine(t *testing.T) {
	for _, test := range []struct{ name, script string }{
		{"invalid", "not an executable"},
		{"exit", "#!/bin/sh\nexit 1\n"},
		{"timeout", "#!/bin/sh\nexec sleep 15\n"},
		{"early-exit", "#!/bin/sh\nprintf '\\001' >&3\nexit 1\n"},
	} {
		t.Run(test.name, func(t *testing.T) {
			m, seed := fixture(t)
			s := state{Active: seed}
			next := build{"a", "0.1.0"}
			if err := os.WriteFile(m.path(next), []byte(test.script), 0700); err != nil {
				t.Fatal(err)
			}
			current, err := m.switchTo(context.Background(), &s, nil, next)
			if err != nil {
				t.Fatal(err)
			}
			defer current.stop()
			if persisted(t, m) != s || s.Active != seed || s.Blocked != next.Version || s.lastUpdate().Version != next.Version || s.lastUpdate().Code != "update_rolled_back" || current.cmd.Path != m.path(seed) {
				t.Fatal("previous release not restored")
			}
			select {
			case <-current.done:
				t.Fatal("restored process exited")
			default:
			}
		})
	}
}

func TestReleaseOrder(t *testing.T) {
	versions := []string{"0.1.0-preview.1", "0.1.0-rc.2", "0.1.0-rc.10", "0.1.0", "0.1.1", "0.2.0", "0.10.0", "1.0.0"}
	for i, v := range versions {
		r := release{Version: v, Channel: "preview"}
		if !r.valid() {
			t.Fatal(v)
		}
		for j, current := range versions {
			if r.newerThan(state{Active: build{Version: current}}) != (i > j) {
				t.Fatal(current, v)
			}
		}
	}
	for _, v := range []string{"v1.0.0", "0.1", "0.1.0-rc.01", "0.1.0-rc.1", "0.1.0+sha", "0.1.1-dev", "01.2.3"} {
		if (release{Channel: "stable", Version: v}).valid() {
			t.Fatal("invalid stable release", v)
		}
	}
	s := state{Active: build{Version: "0.1.0"}, Blocked: "0.1.2"}
	for _, v := range []string{"0.1.1", "0.1.2", "0.1.3"} {
		if (release{Version: v}).newerThan(s) != (v == "0.1.3") {
			t.Fatal("rollback floor", v)
		}
	}
}

type manifestCounter int

func (n *manifestCounter) RoundTrip(*http.Request) (*http.Response, error) {
	*n++
	return &http.Response{
		StatusCode: 200,
		Body:       io.NopCloser(strings.NewReader(`{"version":"0.1.0","channel":"stable"}`)),
	}, nil
}

func TestHeartbeatChecksAndOutageFallback(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var requests manifestCounter
		m := manager{origin: "https://panel.invalid", client: &http.Client{Transport: &requests}}
		c := &child{done: make(chan struct{}), versions: make(chan string)}
		defer close(c.done)
		s := state{Active: build{Version: "0.1.0"}, Blocked: "0.1.1"}
		go m.watch(t.Context(), s, c)
		check := func(want manifestCounter) {
			t.Helper()
			synctest.Wait()
			if requests != want {
				t.Fatalf("got %d manifest requests, want %d", requests, want)
			}
		}
		for i := range 24 * 60 {
			time.Sleep(time.Minute)
			c.versions <- []string{"0.1.0", "0.1.1", "0.0.9", "", "bad"}[i%5]
		}
		check(0)
		c.versions <- "0.1.2"
		check(1)
		time.Sleep(10*time.Minute - time.Second)
		check(1)
		time.Sleep(time.Second)
		check(2)
		time.Sleep(10 * time.Minute)
		check(3)
		for range 15 {
			time.Sleep(time.Minute)
			c.versions <- "0.1.0"
		}
		check(3)
	})
}
