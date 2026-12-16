package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"sync"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/update"
)

func superviseCommand(ctx context.Context, args []string, _ io.Writer) error {
	check := len(args) > 0 && args[0] == "--check"
	if check {
		args = args[1:]
	}
	if len(args) != 2 || args[0] != "--config" {
		return errors.New("supervise requires --config")
	}
	config, err := loadManagedConfig(args[1])
	if err != nil {
		return err
	}
	identity, err := control.LoadIdentity(config.IdentityDir, os.Getenv("PALSPROXY_PANEL_ORIGIN"), false)
	if err != nil {
		return err
	}
	if check {
		panel, err := control.NewPanel(identity.PanelOrigin, identity.MachineToken, false)
		if err != nil {
			return err
		}
		defer panel.Close()
		_, err = panel.Configuration(ctx, config.MachineID)
		return err
	}
	return update.Run(ctx, args[1], identity.PanelOrigin, version)
}

func supervisedReporter(reporter *control.Reporter) {
	reporter.OnApplied = sync.OnceFunc(func() {
		if ready := os.NewFile(3, "update-ready"); ready != nil {
			_, _ = ready.Write([]byte{1})
			_ = ready.Close()
		}
	})
	report := func(status control.UpdateStatus, initial bool) {
		switch status.Code {
		case "update_trial", "update_stage_failed", "update_rolled_back", "update_installed":
			reporter.Update(status)
			// Restoring an old success after a reboot is not another installation.
			if !initial || status.Code != "update_installed" {
				reporter.Log(control.AgentLog{Code: status.Code})
			}
		}
	}
	var initial control.UpdateStatus
	if json.Unmarshal([]byte(os.Getenv("PALSPROXY_UPDATE_EVENT")), &initial) == nil {
		report(initial, true)
	}
	go func() {
		decoder := json.NewDecoder(os.Stdin)
		for {
			var status control.UpdateStatus
			if decoder.Decode(&status) != nil {
				return
			}
			report(status, false)
		}
	}()
}
