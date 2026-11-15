package core

import (
	"context"
	"errors"
	"net"
	"os"
	"testing"

	"github.com/sagernet/sing/common/uot"
)

func TestUDPOverTCPSetupDeadline(t *testing.T) {
	server, client := net.Pipe()
	defer server.Close()
	defer client.Close()
	// An authenticated peer that never sends its UOT request must terminate
	// before packet forwarding, including streams without socket deadlines.
	forward := &accountProxyForwarder{}
	err := forward.forwardUDPOverTCP(context.Background(), server, uot.RequestDestination(2))
	if !errors.Is(err, os.ErrDeadlineExceeded) {
		t.Fatalf("expected setup timeout, got %v", err)
	}
}
