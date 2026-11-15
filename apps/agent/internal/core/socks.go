package core

import (
	"context"
	"errors"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/protocol/socks/socks5"
	"net"
	"net/netip"
	"time"

	"github.com/sagernet/sing/common/auth"
)

type SOCKS = accountProxyConfig

func StartSOCKS(input SOCKS) (*Instance, error) {
	return startAccountProxy(input, "SOCKS", func(server *accountProxyServer, conn net.Conn, authenticator *auth.Authenticator) {
		handler := &accountProxyForwarder{server: server, control: conn}
		_ = handleSocksConnection(server.ctx, conn, authenticator, handler)
	})
}

func (h *accountProxyForwarder) authorizeSOCKS(ctx context.Context, command byte, destination M.Socksaddr) error {
	username, ok := auth.UserFromContext[string](ctx)
	counter := h.server.account(username)
	if !ok || counter == nil {
		return errors.New("proxy identity unavailable")
	}
	if counter.probe == nil {
		return nil
	}
	destination = destination.Unwrap()
	if counter.probeRevoked.Load() || command != socks5.CommandConnect || destination.Fqdn != "" || !counter.probe.Allows(netip.AddrPortFrom(destination.Addr, destination.Port), time.Now()) || counter.probeUsed.Load() {
		return errors.New("probe command unavailable")
	}
	return nil
}
