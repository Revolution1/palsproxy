package main

import (
	"context"
	"crypto/x509"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"palsproxy/agent/internal/acmeissuer"
	"palsproxy/agent/internal/certificates"
	"time"
)

func issuerCommand(ctx context.Context, args []string, output io.Writer) error {
	flags := flag.NewFlagSet("issuer", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dir := flags.String("state-dir", "", "Private issuer account directory")
	panel := flags.String("panel-origin", "", "Bound HTTPS panel origin")
	id := flags.String("issuer-id", "", "Stable issuer UUID")
	environment := flags.String("environment", "staging", "Explicit CA environment bound to the account")
	trustFile := flags.String("certificate-ca-file", "", "Explicit staging certificate trust roots; omitted disables issuance")
	listen := flags.String("listen", "127.0.0.1:9791", "Literal loopback address behind authenticated HTTPS termination")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			fmt.Fprintln(output, "issuer --state-dir <private-directory> --panel-origin <https-origin> --issuer-id <uuid> [--environment staging|production] [--listen 127.0.0.1:9791] [--certificate-ca-file <pem-roots>]; requires PALSPROXY_ISSUER_TOKEN and a registered account in the selected environment")
			return nil
		}
		return errors.New("invalid issuer arguments")
	}
	if _, err := acmeissuer.DirectoryForEnvironment(*environment); err != nil {
		return errors.New("environment must be staging or production")
	}
	if *environment == "production" && *trustFile != "" {
		return errors.New("production issuer uses system trust roots; custom trust files are not accepted")
	}
	host, _, err := net.SplitHostPort(*listen)
	ip := net.ParseIP(host)
	if err != nil || ip == nil || !ip.IsLoopback() || flags.NArg() != 0 || *dir == "" || *panel == "" || *id == "" {
		return errors.New("issuer requires bound account state and a literal loopback listener")
	}
	secret := os.Getenv("PALSPROXY_ISSUER_TOKEN")
	if len(secret) < 32 {
		return errors.New("PALSPROXY_ISSUER_TOKEN must contain at least 32 characters")
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	var roots *x509.CertPool
	if *environment == "production" {
		roots, err = x509.SystemCertPool()
		if err != nil || roots == nil {
			return errors.New("system certificate trust roots unavailable")
		}
	}
	if *trustFile != "" {
		f, e := os.Open(*trustFile)
		if e != nil {
			return errors.New("unable to read issuer certificate trust roots")
		}
		info, e := f.Stat()
		if e != nil || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
			f.Close()
			return errors.New("invalid issuer certificate trust file")
		}
		data, e := io.ReadAll(io.LimitReader(f, 1024*1024+1))
		f.Close()
		if e != nil {
			return errors.New("unable to read issuer certificate trust roots")
		}
		roots, e = certificates.ParseTrustRoots(data)
		if e != nil {
			return e
		}
	}
	store, err := acmeissuer.LoadAccountStoreForEnvironment(*dir, *panel, *id, *environment)
	if err != nil {
		return errors.New("unable to load existing issuer account")
	}
	defer store.Close()
	snapshot, err := store.Snapshot()
	if err != nil || snapshot.State != "registered" {
		return errors.New("issuer requires a registered account; inspect status or recover with issuer-account")
	}
	listener, err := net.Listen("tcp", *listen)
	if err != nil {
		return errors.New("unable to bind issuer listener")
	}
	defer listener.Close()
	if _, err = fmt.Fprintf(output, "PalsProxy %s issuer listening on %s\n", *environment, listener.Addr()); err != nil {
		return errors.New("unable to write issuer startup status")
	}
	run, cancel := context.WithCancel(ctx)
	defer cancel()
	server := &http.Server{Handler: acmeissuer.HandlerWithTrust(secret, store, roots), BaseContext: func(net.Listener) context.Context { return run }, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		<-run.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if server.Shutdown(shutdown) != nil {
			server.Close()
		}
	}()
	err = server.Serve(listener)
	cancel()
	<-stopped
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		return errors.New("issuer server stopped unexpectedly")
	}
	return nil
}
