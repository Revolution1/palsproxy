package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"palsproxy/agent/internal/control"
	"syscall"
)

var version = "0.0.0-dev"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "issuer-account" {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		err := issuerAccountCommand(ctx, os.Args[2:], os.Stdout)
		stop()
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "prepare-certificate-request" {
		if err := prepareCertificateRequest(os.Args[2:], os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "backup-usage" {
		if err := backupUsage(os.Args[2:], os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && (os.Args[1] == "managed" || os.Args[1] == "supervise") {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		command := managedCommand
		if os.Args[1] == "supervise" {
			command = superviseCommand
		}
		err := command(ctx, os.Args[2:], os.Stderr)
		stop()
		if err != nil && !errors.Is(err, context.Canceled) && !errors.Is(err, flag.ErrHelp) {
			fmt.Fprintln(os.Stderr, "Managed agent stopped; check local configuration, panel access and pending usage.")
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "check-certificate" {
		if err := checkCertificate(os.Args[2:], os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) < 2 || os.Args[1] == "version" {
		fmt.Printf("PalsProxy Agent %s\nAvailable modes: enroll, control (heartbeat only), managed (multi-protocol nodes), supervise (automatic updates), check-certificate, prepare-certificate-request, issuer-account (isolated staging/production accounts), backup-usage.\n", version)
		return
	}
	if os.Args[1] == "control" {
		runControl()
		return
	}
	if os.Args[1] == "enroll" {
		runEnroll()
		return
	}
	fmt.Fprintln(os.Stderr, "Unknown command; use version, enroll, control, managed, supervise, check-certificate, prepare-certificate-request, issuer-account or backup-usage.")
	os.Exit(2)
}

func runControl() {
	flags := flag.NewFlagSet("control", flag.ExitOnError)
	local := flags.Bool("allow-local-http", false, "Allow a literal loopback HTTP panel for local testing")
	identityDir := flags.String("identity-dir", "", "Private directory used during enrollment")
	flags.Parse(os.Args[2:])
	if flags.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "Unexpected control arguments.")
		os.Exit(2)
	}
	origin, token := os.Getenv("PALSPROXY_PANEL_ORIGIN"), os.Getenv("PALSPROXY_MACHINE_TOKEN")
	if *identityDir != "" {
		if token != "" {
			fmt.Fprintln(os.Stderr, "Choose identity directory or environment credential, not both.")
			os.Exit(2)
		}
		identity, err := control.LoadIdentity(*identityDir, origin, *local)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		token = identity.MachineToken
	}
	panel, err := control.NewPanel(origin, token, *local)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	defer panel.Close()
	reporter, err := control.NewReporter(version)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	fmt.Println("PalsProxy control heartbeat started. Proxy core is not configured.")
	if err = control.Run(ctx, panel, reporter); err != nil && !errors.Is(err, context.Canceled) {
		fmt.Fprintln(os.Stderr, "Control heartbeat stopped; check panel access and machine credentials.")
		os.Exit(1)
	}
}

func runEnroll() {
	flags := flag.NewFlagSet("enroll", flag.ExitOnError)
	local := flags.Bool("allow-local-http", false, "Allow a literal loopback HTTP panel for local testing")
	dir := flags.String("identity-dir", "", "Private directory for persistent machine identity (required)")
	flags.Parse(os.Args[2:])
	if flags.NArg() != 0 || *dir == "" {
		fmt.Fprintln(os.Stderr, "Enrollment requires --identity-dir and no extra arguments.")
		os.Exit(2)
	}
	identity, err := control.LoadOrCreateIdentity(*dir, os.Getenv("PALSPROXY_PANEL_ORIGIN"), *local)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	result, err := control.Enroll(ctx, identity, os.Getenv("PALSPROXY_ENROLLMENT_TOKEN"), *local)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Printf("Machine %s paired. Start control with the same identity directory and panel origin.\n", result.MachineID)
}
