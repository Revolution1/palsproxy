package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/usagequeue"
	"path/filepath"
)

func backupUsage(args []string, output io.Writer) error {
	flags := flag.NewFlagSet("backup-usage", flag.ContinueOnError)
	flags.SetOutput(output)
	configPath := flags.String("config", "", "Private managed configuration")
	target := flags.String("output", "", "New backup file in a private directory")
	local := flags.Bool("allow-local-http", false, "Allow loopback HTTP identities")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *configPath == "" || *target == "" {
		return errors.New("backup-usage requires --config and --output")
	}
	config, err := loadManagedConfig(*configPath)
	if err != nil {
		return err
	}
	identity, err := control.LoadIdentity(config.IdentityDir, os.Getenv("PALSPROXY_PANEL_ORIGIN"), *local)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(filepath.Join(config.UsageDir, "usage.db")); err != nil {
		return errors.New("existing usage database required")
	}
	binding := sha256.Sum256([]byte(identity.PanelOrigin + "\n" + config.MachineID))
	queue, err := usagequeue.Open(config.UsageDir, hex.EncodeToString(binding[:]))
	if err != nil {
		return errors.New("unable to open usage queue; stop managed agent before backup")
	}
	defer queue.Close()
	if err := queue.Backup(*target); err != nil {
		return err
	}
	_, err = fmt.Fprintln(output, "Usage queue backup complete.")
	return err
}
