package main

import (
	"encoding/json"
	"errors"
	"flag"
	"io"
	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
)

// Local preparation only: no issuance, network requests or certificate deployment.
func prepareCertificateRequest(args []string, output io.Writer) error {
	flags := flag.NewFlagSet("prepare-certificate-request", flag.ContinueOnError)
	flags.SetOutput(output)
	local := flags.Bool("allow-local-http", false, "Allow literal loopback HTTP for local testing")
	directory := flags.String("state-dir", "", "Existing private certificate request directory")
	origin := flags.String("panel-origin", "", "HTTPS panel origin used to bind local state")
	machine := flags.String("machine-id", "", "Machine UUID")
	node := flags.String("node-id", "", "Node UUID")
	revision := flags.Uint64("node-revision", 0, "Expected node revision")
	request := flags.String("request-id", "", "Stable request UUID; reuse only for the same intent")
	name := flags.String("server-name", "", "Single DNS name to request")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *directory == "" {
		return errors.New("provide a private state directory and certificate request intent")
	}
	panel, err := control.Origin(*origin, *local)
	if err != nil {
		return errors.New("provide a valid panel origin (HTTPS unless explicitly allowing loopback HTTP)")
	}
	store, err := certrequest.Open(*directory, panel.String(), *machine)
	if err != nil {
		return err
	}
	defer store.Close()
	result, err := store.Prepare(certrequest.Intent{RequestID: *request, MachineID: *machine, NodeID: *node, NodeRevision: *revision, ServerName: *name})
	if err != nil {
		return err
	}
	if err := json.NewEncoder(output).Encode(result); err != nil {
		return errors.New("unable to write public certificate request; retry the same request ID")
	}
	return nil
}
