package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"palsproxy/agent/internal/certificates"
	"path/filepath"
	"strings"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/diagnostics"
	"palsproxy/agent/internal/managed"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/update"
	"palsproxy/agent/internal/usagequeue"
)

type managedConfig struct {
	Reporting *struct {
		Sync         int `json:"sync_seconds"`
		Certificates int `json:"certificate_poll_seconds"`
		Usage        int `json:"usage_flush_seconds"`
	} `json:"reporting,omitempty"`
	IssuedCertificateCA string `json:"issued_certificate_ca,omitempty"`
	MachineID           string `json:"machine_id"`
	IdentityDir         string `json:"identity_dir"`
	UsageDir            string `json:"usage_dir"`
	CertificateDir      string `json:"certificate_dir"`
	Certificates        map[string]struct {
		Certificate string `json:"certificate"`
		PrivateKey  string `json:"private_key"`
		CA          string `json:"ca,omitempty"`
	} `json:"certificates"`
}

func loadManagedConfig(path string) (managedConfig, error) {
	var config managedConfig
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
		return config, errors.New("managed config must be private and regular")
	}
	data, err := readCertificateFile(path, 64*1024)
	if err != nil {
		return config, errors.New("unable to read managed config")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&config) != nil || decoder.Decode(new(any)) != io.EOF {
		return config, errors.New("invalid managed config")
	}
	// Reuse the wire contract to validate machine identity before opening storage.
	probe, _ := json.Marshal(nodeconfig.Snapshot{MachineID: config.MachineID, Nodes: []nodeconfig.Node{}})
	if _, err := nodeconfig.Parse(probe, config.MachineID); err != nil {
		return config, errors.New("invalid managed machine ID")
	}
	for _, dir := range []string{config.IdentityDir, config.UsageDir, config.CertificateDir} {
		if !filepath.IsAbs(dir) {
			return config, errors.New("managed directories must be absolute")
		}
	}
	if config.Certificates == nil || len(config.Certificates) > 100 {
		return config, errors.New("certificate alias map is required")
	}
	if config.IssuedCertificateCA != "" && config.IssuedCertificateCA != "system" && !filepath.IsAbs(config.IssuedCertificateCA) {
		return config, errors.New("issued certificate CA file must be absolute")
	}
	return config, nil
}

func managedCommand(ctx context.Context, args []string, output io.Writer) error {
	flags := flag.NewFlagSet("managed", flag.ContinueOnError)
	flags.SetOutput(output)
	path := flags.String("config", "", "Private local JSON configuration (required)")
	auto := flags.Bool("auto-update", false, "Enable single-process updates under systemd")
	check := flags.Bool("check", false, "Validate configuration and panel access without opening listeners")
	local := flags.Bool("allow-local-http", false, "Allow literal loopback HTTP for local testing")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *path == "" {
		return errors.New("managed requires --config and no extra arguments")
	}
	config, err := loadManagedConfig(*path)
	if err != nil {
		return err
	}
	if os.Getenv("PALSPROXY_MACHINE_TOKEN") != "" {
		return errors.New("managed uses enrolled identity, not an environment machine token")
	}
	if *auto && (*local || *check) {
		return errors.New("automatic updates require a managed HTTPS service")
	}
	identity, err := control.LoadIdentity(config.IdentityDir, os.Getenv("PALSPROXY_PANEL_ORIGIN"), *local)
	if err != nil {
		return err
	}
	reporter, err := control.NewReporter(version)
	if err != nil {
		return err
	}
	serve := func(ctx context.Context) error {
		return serveManaged(ctx, config, identity, reporter, *local, *check, output)
	}
	if *auto {
		return update.Run(ctx, *path, identity.PanelOrigin, version, reporter, serve)
	}
	return serve(ctx)
}

// All runtime resources are released before the updater replaces this process.
func serveManaged(ctx context.Context, config managedConfig, identity control.Identity, reporter *control.Reporter, local, check bool, output io.Writer) error {
	timings := managed.DefaultTimings()
	if config.Reporting != nil {
		timings = managed.Timings{Sync: time.Duration(config.Reporting.Sync) * time.Second, Certificates: time.Duration(config.Reporting.Certificates) * time.Second, UsageFlush: time.Duration(config.Reporting.Usage) * time.Second}
	}
	if err := timings.Validate(); err != nil {
		return err
	}
	var receiveRoots *x509.CertPool
	if config.IssuedCertificateCA == "system" {
		var err error
		receiveRoots, err = x509.SystemCertPool()
		if err != nil || receiveRoots == nil {
			return errors.New("system certificate trust roots unavailable")
		}
	} else if config.IssuedCertificateCA != "" {
		data, e := readCertificateFile(config.IssuedCertificateCA, 1024*1024)
		if e != nil {
			return errors.New("unable to read issued certificate trust file")
		}
		receiveRoots, e = certificates.ParseTrustRoots(data)
		if e != nil {
			return e
		}
	}
	panel, err := control.NewPanel(identity.PanelOrigin, identity.MachineToken, local)
	if err != nil {
		return err
	}
	defer panel.Close()
	// The updater stages .agent-* and runs --check while the old runtime still
	// serves. Even a manifest fetched independently needs a current site grant.
	if check {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		if strings.HasPrefix(filepath.Base(exe), ".agent-") {
			return panel.CheckCandidate(ctx, config.MachineID, version)
		}
	}
	// Authenticate the configured machine before opening/replaying its queue.
	if _, err := panel.Configuration(ctx, config.MachineID); err != nil {
		return err
	}
	if check {
		return nil
	}
	entries := make(map[string]control.CertificateFiles, len(config.Certificates))
	for alias, files := range config.Certificates {
		entries[alias] = control.CertificateFiles{Certificate: files.Certificate, PrivateKey: files.PrivateKey, CA: files.CA}
	}
	store, err := control.OpenCertificateStore(config.CertificateDir, entries)
	if err != nil {
		return err
	}
	defer store.Close()
	binding := sha256.Sum256([]byte(identity.PanelOrigin + "\n" + config.MachineID))
	queue, err := usagequeue.Open(config.UsageDir, hex.EncodeToString(binding[:]))
	if err != nil {
		return err
	}
	defer queue.Close()
	requests, err := openManagedCertificateRequests(config, identity.PanelOrigin)
	if err != nil {
		return err
	}
	defer requests.Close()
	fleet := core.NewFleetWithIssuedCertificates(config.MachineID, store, requests, receiveRoots)
	logs := diagnostics.Start(config.UsageDir, hex.EncodeToString(binding[:]))
	defer logs.Close()
	reporter.AttachLocal(logs)
	fleet.Diagnostics = logs
	stopQueries := panel.ServeDiagnostics(ctx, logs, reporter)
	defer stopQueries()
	reporter.Log(control.AgentLog{Code: "managed_started"})
	defer reporter.Log(control.AgentLog{Code: "managed_stopped"})
	return managed.RunWithTimings(ctx, panel, reporter, fleet, config.MachineID, queue, requests, func(status managed.CertificatePreparation) {
		switch status.State {
		case "idle", "prepared", "waiting_for_current_tasks", "awaiting_deployment",
			"poll_failed", "configuration_failed", "storage_failed", "submission_failed", "receive_failed":
			reporter.Log(control.AgentLog{Code: "certificate_" + status.State})
		}
		fmt.Fprintf(output, "certificate preparation: %s (submitted=%d skipped=%d failed=%d received=%d cached=%d)\n", status.State, status.Submitted, status.Skipped, status.Failed, status.Received, status.Cached)
	}, receiveRoots, timings)
}

// Keys must not be included in usage backups. Resolve existing parent paths
// before checking containment; an operator's symlink must not defeat separation.
func openManagedCertificateRequests(config managedConfig, origin string) (*certrequest.Store, error) {
	parent, err := filepath.EvalSymlinks(config.CertificateDir)
	if err != nil {
		return nil, errors.New("unable to resolve certificate directory")
	}
	directory := filepath.Join(parent, "requests")
	for _, root := range []string{config.UsageDir, config.IdentityDir} {
		resolved, err := filepath.EvalSymlinks(root)
		if err != nil {
			return nil, errors.New("unable to resolve managed storage")
		}
		rel, err := filepath.Rel(resolved, directory)
		if err != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))) {
			return nil, errors.New("certificate request keys must be outside identity and usage storage")
		}
	}
	if err := os.Mkdir(directory, 0700); err != nil && !os.IsExist(err) {
		return nil, errors.New("unable to prepare private certificate request directory")
	}
	return certrequest.Open(directory, origin, config.MachineID)
}
