package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"io"
	"os"
	"palsproxy/agent/internal/probe"
)

// The operator registry supplies both credentials and the fixed destination.
// Callers can only select an existing node and a durable attempt identifier.
func probeCommand(ctx context.Context, args []string, out io.Writer) error {
	flags := flag.NewFlagSet("probe", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	path := flags.String("config", "", "Private operator registry")
	id := flags.String("node", "", "Registered node ID")
	attempt := flags.String("attempt", "", "Unique attempt ID; reuse only to recover its result")
	if flags.Parse(args) != nil || flags.NArg() != 0 {
		return errors.New("invalid probe arguments")
	}
	config, err := loadProbeConfig(*path)
	if err != nil {
		return err
	}
	var selected *probe.Node
	seen := map[string]bool{}
	for index := range config.Nodes {
		node := &config.Nodes[index]
		if seen[node.ID] {
			return errors.New("duplicate registered node")
		}
		seen[node.ID] = true
		if node.ID == *id {
			selected = node
		}
	}
	if selected == nil {
		return errors.New("node is not registered for probing")
	}
	store, err := probe.Open(config.StoreDir)
	if err != nil {
		return err
	}
	defer store.Close()
	var result probe.Result
	if config.Point != "" || config.TargetIP != "" {
		executor, e := probe.NewExecutor(config, store)
		if e != nil {
			return e
		}
		if selected.TargetIP == "" {
			selected.TargetIP = config.TargetIP
		}
		output, e := executor.Execute(ctx, probe.ExecuteInput{RequestID: *attempt, Node: *selected})
		result, err = output.Result, e
	} else {
		result, err = store.Execute(ctx, probe.New(), *attempt, *selected, config.Target, config.DailyLimit)
	}
	if err != nil {
		return err
	}
	return json.NewEncoder(out).Encode(result)
}

func loadProbeConfig(path string) (probe.Config, error) {
	var config probe.Config
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
		return config, errors.New("probe registry must be private and regular")
	}
	data, err := readCertificateFile(path, 1024*1024)
	if err != nil {
		return config, errors.New("unable to read probe registry")
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&config) != nil || decoder.Decode(new(any)) != io.EOF || len(config.Nodes) == 0 || len(config.Nodes) > 1000 {
		return config, errors.New("invalid probe registry")
	}
	return config, nil
}
