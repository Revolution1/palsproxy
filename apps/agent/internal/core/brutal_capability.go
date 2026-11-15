package core

import (
	"context"
	"errors"
	"net"
	"time"

	mux "github.com/sagernet/sing-mux"
	"palsproxy/agent/internal/multiplexconfig"
)

// BrutalAvailable is only an OS build flag. Check the same library socket
// options used for real sessions before acknowledging a running node. The
// temporary loopback socket changes no system-wide congestion settings.
func verifyBrutalCapability(ctx context.Context, options *multiplexconfig.Options) error {
	if options == nil || options.Brutal == nil {
		return nil
	}
	unavailable := errors.New("multiplex brutal unavailable on this host")
	if !mux.BrutalAvailable {
		return unavailable
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return unavailable
	}
	defer listener.Close()
	dialer := net.Dialer{Timeout: time.Second}
	conn, err := dialer.DialContext(ctx, "tcp4", listener.Addr().String())
	if err != nil {
		return unavailable
	}
	defer conn.Close()
	if err := mux.SetBrutalOptions(conn, options.SendBPS()); err != nil {
		return unavailable
	}
	return nil
}
