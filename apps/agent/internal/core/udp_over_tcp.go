package core

import (
	"context"
	"net"
	"os"
	"time"

	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/common/uot"
)

func isUDPOverTCP(destination M.Socksaddr) bool {
	return destination.Fqdn == uot.MagicAddress || destination.Fqdn == uot.LegacyMagicAddress
}

// Share the upstream framing and payload accounting across stream protocols.
func (h *accountProxyForwarder) forwardUDPOverTCP(ctx context.Context, stream net.Conn, destination M.Socksaddr) error {
	request := uot.Request{}
	if destination.Fqdn == uot.MagicAddress {
		// HTTP/2 and HTTP/3 streams do not implement socket read deadlines.
		timer := time.AfterFunc(10*time.Second, func() { stream.Close() })
		parsed, err := uot.ReadRequest(stream)
		if !timer.Stop() {
			// The deadline callback may already be closing the stream. Never
			// hand a timed-out connection to packet forwarding after parsing.
			return os.ErrDeadlineExceeded
		}
		if err != nil {
			return err
		}
		request = *parsed
	}
	return h.forwardPackets(ctx, uot.NewConn(stream, request))
}
