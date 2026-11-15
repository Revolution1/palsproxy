package core

import (
	"bufio"
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"net/netip"
	"time"

	"github.com/sagernet/sing/common/auth"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	singhttp "github.com/sagernet/sing/protocol/http"
)

// ProxyAccount separates member identity from authentication credentials.
type ProxyAccount struct{ ID, Username, Password string }
type HTTPMember = ProxyAccount
type HTTP struct {
	Transport TLSNode
	TLS       bool
	Accounts  []HTTPMember
}

func StartHTTP(input HTTP) (*Instance, error) {
	return startAccountProxy(accountProxyConfig{Transport: input.Transport, TLS: input.TLS, Accounts: input.Accounts}, "HTTP", serveHTTPAccount)
}

// Peek using the standard parser, then replay its bounded input to sing's full
// HTTP implementation. Probe identities may enter only a CONNECT tunnel. A
// normal keep-alive session receives only the configured member authenticator.
func serveHTTPAccount(server *accountProxyServer, conn net.Conn, configured *auth.Authenticator) {
	var prefix bytes.Buffer
	request, err := http.ReadRequest(bufio.NewReader(io.LimitReader(io.TeeReader(conn, &prefix), 65536)))
	if err != nil {
		return
	}
	authenticated := configured
	credentials := request.Header.Get("Proxy-Authorization")
	credentialRequest := &http.Request{Header: make(http.Header)}
	credentialRequest.Header.Set("Authorization", credentials)
	username, password, ok := credentialRequest.BasicAuth()
	forwarder := &accountProxyForwarder{server: server, control: conn}
	counter := server.account(username)
	if ok && counter != nil && counter.probe != nil && (configured.Verify(username, password) || forwarder.verifyProbe(username, password)) {
		destination := M.ParseSocksaddr(request.URL.Host).Unwrap()
		if counter.probeRevoked.Load() || request.Method != "CONNECT" || destination.Fqdn != "" || !destination.Addr.IsValid() || !counter.probe.Allows(netip.AddrPortFrom(destination.Addr, destination.Port), time.Now()) || counter.probeUsed.Load() {
			_, _ = io.WriteString(conn, "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
			return
		}
		authenticated = auth.NewAuthenticator([]auth.User{{Username: username, Password: password}})
	}
	replay := bufio.NewReader(io.MultiReader(&prefix, conn))
	_ = singhttp.HandleConnectionEx(server.ctx, conn, replay, authenticated, &httpAccountForwarder{forwarder}, M.SocksaddrFromNet(conn.RemoteAddr()), nil)
}

type httpAccountForwarder struct{ forwarder *accountProxyForwarder }

func (h *httpAccountForwarder) NewConnectionEx(ctx context.Context, conn net.Conn, source, destination M.Socksaddr, onClose N.CloseHandlerFunc) {
	defer conn.Close()
	if !h.forwarder.server.beginStream() {
		if onClose != nil {
			onClose(net.ErrClosed)
		}
		return
	}
	defer h.forwarder.server.workers.Done()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	// Use the actual accepted socket as the peer; forwarded HTTP headers do not
	// participate in the online-IP ledger.
	err := h.forwarder.NewConnection(ctx, conn, M.Metadata{Source: source, Destination: destination})
	if onClose != nil {
		onClose(err)
	}
}
