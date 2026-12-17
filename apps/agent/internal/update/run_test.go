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
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"palsproxy/agent/internal/control"
)

func fixture(t *testing.T) (*manager, build) {
	t.Helper()
	root := t.TempDir()
	m := &manager{dir: filepath.Join(root, "releases"), config: filepath.Join(root, "managed.json")}
	if err := os.Mkdir(m.dir, 0700); err != nil {
		t.Fatal(err)
	}
	seed := build{"a", "0.1.0-rc.1"}
	if err := os.Symlink(seed.Slot, filepath.Join(m.dir, "current")); err != nil {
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

func loaded(t *testing.T, m *manager, b build) state {
	t.Helper()
	s, err := m.load(m.path(b), b.Version)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifiedUpdate(t *testing.T) {
	m, seed := fixture(t)
	s := state{Active: seed}
	const version = "0.1.0"
	pkg := packaged(t, `#!/bin/sh
case "$1" in
  version) echo 'PalsProxy Agent `+version+`'; exit ;;
  managed) test "$2" = --check && test -f "$4"; exit ;;
esac
exit 1
`)
	r := release{Version: version, Channel: "stable", SHA256: map[string]string{runtime.GOARCH: fmt.Sprintf("%x", sha256.Sum256(pkg))}}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "" || req.Header.Get("Cache-Control") != "no-cache" {
			t.Error("unexpected asset headers")
		}
		switch req.URL.Path {
		case "/downloads/agent/release.json":
			json.NewEncoder(w).Encode(r)
		case "/downloads/agent/sha256/" + r.SHA256[runtime.GOARCH] + "/palsproxy-agent-linux-" + runtime.GOARCH + ".tar.gz":
			w.Write(pkg)
		default:
			t.Error("unexpected asset")
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	m.client, m.origin = server.Client(), server.URL
	ctx := context.Background()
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
		if loaded(t, m, seed) != s {
			t.Fatal("staging altered active slot")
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
	if next.Slot != "b" {
		t.Fatal("overwriting active slot")
	}
	if err := m.save(*next, time.Now().Unix()); err != nil {
		t.Fatal(err)
	}
	s = loaded(t, m, *next)
	if !s.Trial || s.lastUpdate().Code != "update_trial" {
		t.Fatal("missing trial")
	}
	if err := m.confirm(&s); err != nil {
		t.Fatal(err)
	}
	if loaded(t, m, *next) != s || s.lastUpdate().Code != "update_installed" {
		t.Fatal("healthy release not committed")
	}
	if again, err := m.prepare(ctx, s, version); again != nil || err != nil {
		t.Fatal("reinstalled current version")
	}
}

func TestTrial(t *testing.T) {
	for _, scenario := range []string{"timeout", "exit", "lost", "success"} {
		t.Run(scenario, func(t *testing.T) {
			m, seed := fixture(t)
			next := build{"b", "0.1.0"}
			if _, err := m.load(m.path(next), next.Version); err == nil {
				t.Fatal("unrecorded trial")
			}
			if err := m.save(next, time.Now().Unix()); err != nil {
				t.Fatal(err)
			}
			if _, err := m.load(m.path(next), "0.1.1"); err == nil {
				t.Fatal("wrong candidate version")
			}
			trial := loaded(t, m, next)
			synctest.Test(t, func(t *testing.T) {
				r, err := control.NewReporter(next.Version)
				if err != nil {
					t.Fatal(err)
				}
				serve := func(ctx context.Context) error {
					if scenario == "timeout" {
						<-ctx.Done()
						return ctx.Err()
					}
					r.OnApplied("")
					time.Sleep(observation - time.Second)
					if !loaded(t, m, next).Trial {
						t.Error("premature commit")
					}
					if scenario == "success" {
						r.OnApplied("")
					}
					if scenario != "exit" {
						time.Sleep(2 * time.Second)
					}
					return nil
				}
				start := time.Now()
				notified := false
				_, err = m.run(t.Context(), trial, r, serve, startup, func(msg string) error {
					if strings.Contains(msg, "READY=1") {
						notified = true
					}
					return nil
				})
				if scenario == "timeout" {
					if err == nil || time.Since(start) != startup || notified {
						t.Fatal("startup deadline was not enforced")
					}
				} else if scenario == "lost" {
					if err == nil || !notified {
						t.Fatal("trial requires another confirmation")
					}
				} else if err != nil || !notified {
					t.Fatal("missing readiness", err)
				}
			})
			if scenario == "success" {
				if loaded(t, m, next).lastUpdate().Code != "update_installed" {
					t.Fatal("restart lost committed version")
				}
			} else {
				restored := loaded(t, m, seed)
				if restored.Blocked != next.Version || restored.lastUpdate().Code != "update_rolled_back" || (release{Version: next.Version}).newerThan(restored) {
					t.Fatal("failed release not quarantined")
				}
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

type manifestCounter struct{ count atomic.Int32 }

func (n *manifestCounter) RoundTrip(*http.Request) (*http.Response, error) {
	n.count.Add(1)
	return &http.Response{
		StatusCode: 200,
		Body:       io.NopCloser(strings.NewReader(`{"version":"0.1.0","channel":"stable"}`)),
	}, nil
}

func TestHeartbeatChecksRequireSiteGrantEvenDuringOutage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var requests manifestCounter
		m := manager{origin: "https://panel.invalid", client: &http.Client{Transport: &requests}}
		hints := make(chan string)
		done := make(chan struct{})
		defer close(done)
		s := state{Active: build{Version: "0.1.0"}, Blocked: "0.1.1"}
		go m.watch(t.Context(), s, nil, hints, done, startup, func(string) error { return nil })
		hints <- "0.1.0"
		check := func(want int32) {
			t.Helper()
			synctest.Wait()
			if got := requests.count.Load(); got != want {
				t.Fatalf("got %d manifest requests, want %d", got, want)
			}
		}
		for i := range 24 * 60 {
			time.Sleep(time.Minute)
			hints <- []string{"0.1.0", "0.1.1", "0.0.9", "", "bad"}[i%5]
		}
		check(0)
		hints <- "0.1.2"
		check(1)
		// An outage cannot authorize a public-manifest upgrade, even if
		// the former ten-minute fallback would have fired multiple times.
		time.Sleep(20 * time.Minute)
		check(1)
		for range 15 {
			time.Sleep(time.Minute)
			hints <- "0.1.0"
		}
		check(1)
	})
}

func TestPinnedDownloadRetriesAndStopsBeforeTrial(t *testing.T) {
	m, seed := fixture(t)
	const version = "0.1.1"
	pkg := packaged(t, "#!/bin/sh\nif [ \"$1\" = version ]; then echo 'PalsProxy Agent 0.1.1'; fi\nexit 0\n")
	digest := fmt.Sprintf("%x", sha256.Sum256(pkg))
	var count atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		switch req.URL.Path {
		case "/downloads/agent/release.json":
			json.NewEncoder(w).Encode(release{Version: version, Channel: "stable", SHA256: map[string]string{runtime.GOARCH: digest}})
		case "/downloads/agent/sha256/" + digest + "/palsproxy-agent-linux-" + runtime.GOARCH + ".tar.gz":
			switch count.Add(1) {
			case 1:
				w.WriteHeader(http.StatusServiceUnavailable)
			case 2:
				w.Write([]byte("stale"))
			case 3:
				w.Write(pkg)
			default:
				w.Write([]byte("stale"))
			}
		default:
			t.Error("unexpected asset URL")
			w.WriteHeader(404)
		}
	}))
	defer server.Close()
	m.client, m.origin = server.Client(), server.URL
	s := state{Active: seed}
	for i := 0; i < 2; i++ {
		n, err := m.prepareWithRetry(t.Context(), s, version, []time.Duration{0, 0})
		if i == 0 && (err != nil || n == nil || n.Version != version) {
			t.Fatalf("retry failed: %v", err)
		}
		if i == 1 && (n != nil || err != checksumFailed) {
			t.Fatalf("bad checksum accepted: %v", err)
		}
		if count.Load() != int32((i+1)*3) || loaded(t, m, seed) != s {
			t.Fatal("unexpected attempt count or modified active slot")
		}
	}
	if failureCode(fmt.Errorf("sensitive local path")) != storageFailed {
		t.Fatal("unexpected private error")
	}
}
