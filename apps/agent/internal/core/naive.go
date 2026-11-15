package core

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/sagernet/quic-go/http3"

	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/buf"
	"github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	shttp "github.com/sagernet/sing/protocol/http"
	"golang.org/x/net/http2"
	"palsproxy/agent/internal/control"
	codec "palsproxy/naivecodec"
)

type Naive struct {
	Transport  TLSNode
	Accounts   []ProxyAccount
	HTTP3      bool
	UDPOverTCP bool
}

func StartNaive(input Naive) (*Instance, error) {
	transport := input.Transport
	if len(input.Accounts) == 0 || len(transport.Members) != 0 {
		return nil, errors.New("Naive requires explicit authenticated accounts")
	}
	if (transport.Network != "" && transport.Network != "tcp") || transport.WebSocketPath != "" || transport.WebSocketHost != "" {
		return nil, errors.New("unsupported Naive transport")
	}
	members, users, accounts, err := prepareProxyAccounts(input.Accounts, "Naive")
	if err != nil {
		return nil, err
	}
	if _, err = memberClients(transport.Listen, transport.Port, members); err != nil {
		return nil, err
	}
	if _, err = control.ValidateCertificate(transport.Certificate, transport.PrivateKey, transport.ServerName, transport.Roots, time.Now()); err != nil {
		return nil, err
	}
	certificate, err := tls.X509KeyPair(transport.Certificate, transport.PrivateKey)
	if err != nil {
		return nil, errors.New("invalid Naive certificate")
	}
	tlsConfig := &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{certificate}, NextProtos: []string{"h2", "http/1.1"}}
	ctx, cancel := context.WithCancel(context.Background())
	server := &accountProxyServer{ctx: ctx, cancel: cancel, accounts: accounts}
	authenticator := auth.NewAuthenticator(users)
	server.configuredAuthenticator = authenticator
	httpServer := &http.Server{
		TLSConfig:         tlsConfig,
		ReadHeaderTimeout: 10 * time.Second,
		MaxHeaderBytes:    64 * 1024,
		ErrorLog:          log.New(io.Discard, "", 0),
		BaseContext:       func(net.Listener) context.Context { return ctx },
		Handler: http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			serveNaive(server, authenticator, writer, request, input.UDPOverTCP)
		}),
	}
	if err = http2.ConfigureServer(httpServer, &http2.Server{}); err != nil {
		cancel()
		return nil, errors.New("unable to configure Naive HTTP/2")
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(transport.Listen, strconv.Itoa(int(transport.Port))))
	if err != nil {
		cancel()
		return nil, errors.New("unable to start Naive listener")
	}
	server.listener = tls.NewListener(listener, tlsConfig)
	server.stopTransport = func() { httpServer.Close() }
	if input.HTTP3 {
		packet, err := net.ListenPacket("udp", listener.Addr().String())
		if err != nil {
			server.listener.Close()
			cancel()
			return nil, errors.New("unable to start Naive HTTP/3 listener")
		}
		h3 := &http3.Server{TLSConfig: tlsConfig.Clone(), Handler: httpServer.Handler, MaxHeaderBytes: 64 * 1024}
		server.stopTransport = func() {
			httpServer.Close()
			h3.Close()
			packet.Close()
		}
		server.workers.Add(1)
		go func() { defer server.workers.Done(); _ = h3.Serve(packet) }()
	}
	server.workers.Add(1)
	go func() { defer server.workers.Done(); _ = httpServer.Serve(server.listener) }()
	return &Instance{cancel: cancel, accountProxy: server}, nil
}

func serveNaive(server *accountProxyServer, authenticator *auth.Authenticator, writer http.ResponseWriter, request *http.Request, allowUDP bool) {
	if !server.beginStream() {
		writer.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	defer server.workers.Done()
	if request.Method != http.MethodConnect || request.Header.Get("Padding") == "" {
		writer.WriteHeader(http.StatusBadRequest)
		return
	}
	username, password, ok := shttp.ParseBasicAuth(request.Header.Get("Proxy-Authorization"))
	if !ok || (!authenticator.Verify(username, password) && !(&accountProxyForwarder{server: server}).verifyProbe(username, password)) {
		writer.WriteHeader(http.StatusProxyAuthRequired)
		return
	}
	target := request.Header.Get("-connect-authority")
	if target == "" {
		target = request.URL.Host
	}
	if target == "" {
		target = request.Host
	}
	destination := M.ParseSocksaddr(target).Unwrap()
	peer := M.ParseSocksaddr(request.RemoteAddr).Unwrap()
	packet := isUDPOverTCP(destination)
	if !destination.IsValid() || (!packet && destination.Port == 0) || (packet && !allowUDP) || !peer.IsIP() {
		writer.WriteHeader(http.StatusBadRequest)
		return
	}
	flusher, ok := writer.(http.Flusher)
	if !ok {
		writer.WriteHeader(http.StatusInternalServerError)
		return
	}
	writer.Header().Set("Padding", codec.PaddingHeader())
	writer.WriteHeader(http.StatusOK)
	flusher.Flush()
	var stream net.Conn
	if request.ProtoMajor == 1 {
		hijacker, ok := writer.(http.Hijacker)
		if !ok {
			return
		}
		conn, reader, err := hijacker.Hijack()
		if err != nil {
			return
		}
		if count := reader.Reader.Buffered(); count > 0 {
			cached := buf.NewSize(count)
			if _, err = cached.ReadFullFrom(reader.Reader, count); err != nil {
				cached.Release()
				conn.Close()
				return
			}
			conn = bufio.NewCachedConn(conn, cached)
		}
		stream = codec.NewConn(conn)
	} else {
		stream = codec.NewHTTP2Conn(request.Body, writer, flusher, peer)
	}
	defer stream.Close()
	ctx := auth.ContextWithUser(request.Context(), username)
	stop := context.AfterFunc(ctx, func() { stream.Close() })
	defer stop()
	forward := &accountProxyForwarder{server: server, peer: peer}
	if packet {
		_ = forward.forwardUDPOverTCP(ctx, stream, destination)
		return
	}
	_ = forward.NewConnection(ctx, stream, M.Metadata{Source: peer, Destination: destination})
}

func (r *Runtime) ApplyNaive(revision uint64, input Naive) error {
	members := make([]Member, len(input.Accounts))
	for i, account := range input.Accounts {
		members[i] = Member{ID: account.ID, Password: account.Password}
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartNaive(input) })
}
