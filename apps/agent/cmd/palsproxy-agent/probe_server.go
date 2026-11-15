package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"palsproxy/agent/internal/probe"
	"time"
)

func probeServerCommand(ctx context.Context, args []string, out io.Writer) error {
	flags := flag.NewFlagSet("probe-serve", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	path := flags.String("config", "", "Private executor policy")
	address := flags.String("listen", "127.0.0.1:9791", "Local reverse-proxy listener")
	if flags.Parse(args) != nil || flags.NArg() != 0 {
		return errors.New("invalid probe server arguments")
	}
	host, _, err := net.SplitHostPort(*address)
	if err != nil || net.ParseIP(host) == nil || !net.ParseIP(host).IsLoopback() {
		return errors.New("probe listener must be loopback behind the HTTPS service")
	}
	secret := os.Getenv("PALSPROXY_PROBE_TOKEN")
	if len(secret) < 32 {
		return errors.New("probe service credential is required")
	}
	config, err := loadProbeConfig(*path)
	if err != nil {
		return err
	}
	store, err := probe.Open(config.StoreDir)
	if err != nil {
		return err
	}
	defer store.Close()
	executor, err := probe.NewExecutor(config, store)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", *address)
	if err != nil {
		return errors.New("unable to listen for probe requests")
	}
	server := &http.Server{Handler: probe.Handler(secret, executor), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	fmt.Fprintln(out, "PalsProxy probe executor listening on "+listener.Addr().String())
	select {
	case err = <-done:
		if !errors.Is(err, http.ErrServerClosed) {
			return errors.New("probe server stopped")
		}
		return nil
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err = server.Shutdown(shutdown); err != nil {
			server.Close()
		}
		<-done
		return ctx.Err()
	}
}
