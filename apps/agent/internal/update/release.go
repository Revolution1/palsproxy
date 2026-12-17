// Package update stages trusted panel builds without modifying the running Agent.
package update

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"strings"
	"time"

	"golang.org/x/mod/semver"
)

type release struct {
	Version string            `json:"version"`
	Channel string            `json:"channel"`
	SHA256  map[string]string `json:"sha256"`
}

// Only numbered previews, release candidates and final releases are distributable.
// Ordering comes from SemVer, independent of Git clocks and build metadata.
var releaseVersion = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+(-(preview|rc)\.[0-9]+)?$`)

func validVersion(v string) bool {
	return len(v) <= 48 && releaseVersion.MatchString(v) && semver.IsValid("v"+v)
}

func (r release) valid() bool {
	return validVersion(r.Version) && (r.Channel == "preview" ||
		r.Channel == "stable" && semver.Prerelease("v"+r.Version) == "")
}

func (r release) newerThan(s state) bool {
	return semver.Compare("v"+r.Version, "v"+s.Active.Version) > 0 &&
		semver.Compare("v"+r.Version, "v"+s.Blocked) > 0
}

// Only these fixed codes may cross the heartbeat boundary. Never forward errors
// from the network, filesystem or candidate process to the panel.
type stageFailure string

func (e stageFailure) Error() string { return string(e) }

const (
	manifestFailed stageFailure = "manifest"
	downloadFailed stageFailure = "download"
	checksumFailed stageFailure = "checksum"
	packageFailed  stageFailure = "archive"
	versionFailed  stageFailure = "version"
	configFailed   stageFailure = "configuration"
	storageFailed  stageFailure = "storage"
)

func failureCode(err error) stageFailure {
	var code stageFailure
	if errors.As(err, &code) {
		return code
	}
	return storageFailed
}

// Re-read the manifest on each attempt. Only retry before candidate preflight,
// which consumes the site's single-use approval for this slot.
func (m *manager) prepareWithRetry(ctx context.Context, s state, hint string, delays []time.Duration) (*build, error) {
	ctx, cancel := context.WithTimeout(ctx, 6*time.Minute)
	defer cancel()
	for attempt := 0; ; attempt++ {
		next, err := m.prepare(ctx, s, hint)
		if err == nil {
			return next, nil
		}
		code := failureCode(err)
		if attempt >= len(delays) || (code != downloadFailed && code != checksumFailed) {
			return nil, err
		}
		select {
		case <-ctx.Done():
			return nil, err
		case <-time.After(delays[attempt]):
		}
		m.retryAfter = time.Time{}
	}
}

// A broken archive must not cause a large download on every manifest poll.
// Only the single staging goroutine accesses this cooldown.
func (m *manager) backoff(version string) {
	m.retryVersion, m.retryAfter = version, time.Now().Add(time.Minute)
}

func (m *manager) get(ctx context.Context, file string, max int64, dst io.Writer) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, m.origin+"/downloads/agent/"+file, nil)
	if err != nil {
		return err
	}
	// Public assets never receive a machine credential or a server-selected URL.
	req.Header.Set("Cache-Control", "no-cache")
	res, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK || res.ContentLength > max {
		return errors.New("release asset unavailable")
	}
	n, err := io.Copy(dst, io.LimitReader(res.Body, max+1))
	if err != nil {
		return err
	}
	if n > max {
		return errors.New("invalid release asset")
	}
	return nil
}

func (m *manager) prepare(ctx context.Context, s state, hint string) (*build, error) {
	if hint != "" && hint == m.retryVersion && time.Now().Before(m.retryAfter) {
		return nil, nil
	}
	var body strings.Builder
	if err := m.get(ctx, "release.json", 4096, &body); err != nil {
		return nil, downloadFailed
	}
	var r release
	if json.Unmarshal([]byte(body.String()), &r) != nil || !r.valid() {
		return nil, manifestFailed
	}
	// A rolling deployment can briefly expose different builds at the two
	// endpoints. Wait for a consistent pair before downloading the archive.
	if (hint != "" && r.Version != hint) || !r.newerThan(s) {
		return nil, nil
	}
	if m.retryVersion == r.Version && time.Now().Before(m.retryAfter) {
		return nil, nil
	}
	digest := r.SHA256[runtime.GOARCH]
	if b, err := hex.DecodeString(digest); err != nil || len(b) != sha256.Size {
		return nil, manifestFailed
	}
	slot := "a"
	if s.Active.Slot == slot {
		slot = "b"
	}
	next := &build{Slot: slot, Version: r.Version}
	if err := m.stage(ctx, *next, digest); err != nil {
		m.backoff(r.Version)
		return nil, err
	}
	return next, nil
}

func (m *manager) stage(ctx context.Context, next build, digest string) error {
	path := m.path(next)
	archive, err := os.CreateTemp(m.dir, ".package-*")
	if err != nil {
		return err
	}
	defer os.Remove(archive.Name())
	defer archive.Close()
	hash := sha256.New()
	file := "sha256/" + digest + "/palsproxy-agent-linux-" + runtime.GOARCH + ".tar.gz"
	if err = m.get(ctx, file, 24<<20, io.MultiWriter(archive, hash)); err != nil {
		var pathErr *os.PathError
		if errors.As(err, &pathErr) {
			return storageFailed
		}
		return downloadFailed
	}
	if hex.EncodeToString(hash.Sum(nil)) != digest {
		return checksumFailed
	}
	if _, err = archive.Seek(0, io.SeekStart); err != nil {
		return err
	}
	gz, err := gzip.NewReader(archive)
	if err != nil {
		return packageFailed
	}
	defer gz.Close()
	// The packager writes the binary first. Never extract archive paths, links
	// or metadata into the service account's private directories.
	reader := tar.NewReader(io.LimitReader(gz, 96<<20))
	header, err := reader.Next()
	if err != nil || header.Typeflag != tar.TypeReg || header.Name != "palsproxy-agent" || header.Size <= 0 || header.Size > 96<<20 {
		return packageFailed
	}
	bin, err := os.CreateTemp(m.dir, ".agent-*")
	if err != nil {
		return err
	}
	defer os.Remove(bin.Name())
	defer bin.Close()
	if _, err = io.CopyN(bin, reader, header.Size); err != nil {
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return packageFailed
		}
		return err
	}
	if err = bin.Chmod(0700); err != nil {
		return err
	}
	if err = bin.Sync(); err != nil {
		return err
	}
	if err = bin.Close(); err != nil {
		return err
	}
	check, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	output, err := exec.CommandContext(check, bin.Name(), "version").Output()
	if err != nil || !strings.HasPrefix(string(output), "PalsProxy Agent "+next.Version+"\n") {
		return versionFailed
	}
	// Use the candidate's parser while the old Agent is still listening.
	// Static assets may be reachable even when the control plane is down.
	probe, stop := context.WithTimeout(ctx, 35*time.Second)
	defer stop()
	if err = exec.CommandContext(probe, bin.Name(), "managed", "--check", "--config", m.config).Run(); err != nil {
		return configFailed
	}
	// Keep the full distribution including its notices alongside the slot.
	if err = os.Rename(archive.Name(), path+".tar.gz"); err != nil {
		return err
	}
	if err = os.Rename(bin.Name(), path); err != nil {
		return err
	}
	return m.syncDir()
}
