package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"palsproxy/agent/internal/acmeissuer"
	"time"
)

type issuerAccount interface {
	Snapshot() (acmeissuer.AccountSnapshot, error)
	Terms(context.Context) (string, error)
	RegisterOnce(context.Context, string) (acmeissuer.AccountSnapshot, error)
	Recover(context.Context) (acmeissuer.AccountSnapshot, error)
	Close() error
}
type accountOpener func(directory, panel, issuer, environment string, create bool) (issuerAccount, error)

func issuerAccountCommand(ctx context.Context, args []string, output io.Writer) error {
	return runIssuerAccount(ctx, args, output, func(directory, panel, issuer, environment string, create bool) (issuerAccount, error) {
		if create {
			return acmeissuer.OpenAccountStoreForEnvironment(directory, panel, issuer, environment)
		}
		return acmeissuer.LoadAccountStoreForEnvironment(directory, panel, issuer, environment)
	})
}

// This is an operator command, not a managed node enrollment or issuance loop.
func runIssuerAccount(ctx context.Context, args []string, output io.Writer, open accountOpener) error {
	if len(args) == 0 {
		return errors.New("provide issuer-account action: init, status, terms, register, recover or export-native")
	}
	action := args[0]
	if action == "--help" || action == "-h" {
		fmt.Fprintln(output, "issuer-account init|status|terms|register|recover|export-native --state-dir <private-directory> --panel-origin <https-origin> --issuer-id <uuid> [--environment staging|production (default staging)] [register: --accept-terms-url <current-url>] [export-native: --output <new-private-file>]")
		return nil
	}
	switch action {
	case "init", "status", "terms", "register", "recover", "export-native":
	default:
		return errors.New("invalid issuer-account action")
	}
	flags := flag.NewFlagSet("issuer-account", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dir := flags.String("state-dir", "", "Existing private issuer directory")
	panel := flags.String("panel-origin", "", "HTTPS panel origin binding")
	issuer := flags.String("issuer-id", "", "Stable issuer UUID")
	environment := flags.String("environment", "staging", "CA account environment; separate private state is required")
	terms := flags.String("accept-terms-url", "", "Explicitly accepted current selected CA terms URL")
	exportPath := flags.String("output", "", "New private file for native account migration; never stdout")
	if err := flags.Parse(args[1:]); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return runIssuerAccount(ctx, []string{"--help"}, output, open)
		}
		return errors.New("invalid issuer-account arguments")
	}
	caDirectory, err := acmeissuer.DirectoryForEnvironment(*environment)
	if err != nil {
		return errors.New("environment must be staging or production")
	}
	termsProvided := false
	flags.Visit(func(f *flag.Flag) {
		if f.Name == "accept-terms-url" {
			termsProvided = true
		}
	})
	if flags.NArg() != 0 || *dir == "" || *panel == "" || *issuer == "" {
		return errors.New("provide state directory, HTTPS panel origin and stable issuer UUID")
	}
	if action == "register" {
		if !termsProvided {
			return errors.New("registration requires an explicitly accepted --accept-terms-url; inspect terms first")
		}
	} else if termsProvided {
		return errors.New("registration options are valid only for register")
	}
	if (action == "export-native") != (*exportPath != "") {
		return errors.New("export-native requires --output; other actions cannot export secrets")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	store, err := open(*dir, *panel, *issuer, *environment, action == "init")
	if err != nil {
		return errors.New("unable to open issuer account; check existing private state and identity binding")
	}
	defer store.Close()
	bounded, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	var result any
	switch action {
	case "init", "status":
		result, err = store.Snapshot()
	case "terms":
		var current string
		current, err = store.Terms(bounded)
		result = struct {
			Directory string `json:"directory_url"`
			Terms     string `json:"terms_url"`
		}{caDirectory, current}
	case "register":
		result, err = store.RegisterOnce(bounded, *terms)
	case "recover":
		result, err = store.Recover(bounded)
	case "export-native":
		exporter, ok := store.(interface {
			ExportNative(string) (acmeissuer.AccountSnapshot, error)
		})
		if !ok {
			return errors.New("native account export is unavailable")
		}
		result, err = exporter.ExportNative(*exportPath)
	}
	if err != nil {
		switch {
		case errors.Is(err, acmeissuer.ErrTerms):
			return errors.New("CA terms changed or did not match; inspect terms and explicitly accept the current URL")
		case errors.Is(err, acmeissuer.ErrAccountUnknown):
			return errors.New("registration result is unconfirmed; keep this state and use recover, do not initialize another identity")
		case errors.Is(err, acmeissuer.ErrAccountMissing):
			return errors.New("CA account is not yet found; keep the existing key and investigate, do not register a replacement")
		default:
			return errors.New("issuer account operation failed; retain local state and inspect status before recovery")
		}
	}
	if err = json.NewEncoder(output).Encode(result); err != nil {
		return errors.New("unable to write account result; inspect status or recover using the same state")
	}
	return nil
}
