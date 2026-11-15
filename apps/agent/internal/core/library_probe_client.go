package core

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"github.com/enfein/mieru/v3/apis/trafficpattern"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"time"

	anytls "github.com/anytls/sing-anytls"
	clientapi "github.com/enfein/mieru/v3/apis/client"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	"github.com/google/uuid"
	"github.com/sagernet/sing-quic/hysteria"
	"github.com/sagernet/sing-quic/hysteria2"
	"github.com/sagernet/sing-quic/tuic"
	"github.com/sagernet/sing/common/logger"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"google.golang.org/protobuf/proto"
	"palsproxy/agent/internal/mierupattern"
	"palsproxy/agent/internal/probeidentity"
	codec "palsproxy/naivecodec"
)

type DiagnosticCredentials struct{ Username, Password, UUID string }

type ProtocolDiagnosticClient interface {
	DialContext(context.Context, string, string) (net.Conn, error)
	Close() error
}
type libraryDiagnosticClient struct {
	dial  func(context.Context, M.Socksaddr) (net.Conn, error)
	close func() error
}

func (c *libraryDiagnosticClient) Close() error { return c.close() }
func (c *libraryDiagnosticClient) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	if network != "tcp" {
		return nil, errors.New("diagnostic datagrams disabled")
	}
	destination := M.ParseSocksaddr(address)
	if !destination.IsIP() || destination.Port == 0 {
		return nil, errors.New("diagnostic destination must be pinned")
	}
	return c.dial(ctx, destination)
}

// Each adapter delegates the wire protocol to its existing mature implementation.
// username and secret belong only to the independently installed probe identity.
func NewProtocolDiagnosticClient(connection DiagnosticConnection, host string, port uint16, credentials DiagnosticCredentials, rootPEM []byte) (ProtocolDiagnosticClient, error) {
	s := connection.Settings
	username, secret := credentials.Username, credentials.Password
	switch s.Protocol {
	case "vmess", "vless", "trojan", "shadowsocks":
		return NewDiagnosticClient(connection, host, port, secret, rootPEM)
	}
	ctx, cancel := context.WithCancel(context.Background())
	fail := func(err error) (ProtocolDiagnosticClient, error) { cancel(); return nil, err }
	config := &tls.Config{MinVersion: tls.VersionTLS12, ServerName: s.ServerName}
	if len(rootPEM) > 0 {
		config.RootCAs = x509.NewCertPool()
		if !config.RootCAs.AppendCertsFromPEM(rootPEM) {
			return fail(errors.New("invalid diagnostic trust"))
		}
	}
	pinned, err := netip.ParseAddr(host)
	if err != nil {
		return fail(errors.New("diagnostic endpoint must be pinned"))
	}
	endpoint := M.SocksaddrFrom(pinned, port)
	if !endpoint.IsIP() {
		return fail(errors.New("diagnostic endpoint must be pinned"))
	}
	dialer := &N.DefaultDialer{Dialer: net.Dialer{Timeout: 3 * time.Second}}
	wrap := func(dial func(context.Context, M.Socksaddr) (net.Conn, error), close func() error) (ProtocolDiagnosticClient, error) {
		return &libraryDiagnosticClient{dial: dial, close: func() error { cancel(); return close() }}, nil
	}
	switch s.Protocol {
	case "anytls":
		client, err := anytls.NewClient(ctx, anytls.ClientConfig{Password: secret, IdleSessionCheckInterval: time.Second, IdleSessionTimeout: time.Second, Logger: logger.NOP(), DialOut: func(request context.Context) (net.Conn, error) {
			return (&tls.Dialer{NetDialer: &dialer.Dialer, Config: config}).DialContext(request, "tcp", endpoint.String())
		}})
		if err != nil {
			return fail(err)
		}
		return wrap(client.CreateProxy, client.Close)
	case "hysteria":
		client, err := hysteria.NewClient(hysteria.ClientOptions{Context: ctx, Dialer: dialer, Logger: logger.NOP(), ServerAddress: endpoint, SendBPS: s.SendBPS, ReceiveBPS: s.ReceiveBPS, XPlusPassword: s.SalamanderPassword, Password: secret, TLSConfig: &standardTLSConfig{config: config}, UDPDisabled: true})
		if err != nil {
			return fail(err)
		}
		return wrap(client.DialConn, func() error { return client.CloseWithError(net.ErrClosed) })
	case "hysteria2":
		client, err := hysteria2.NewClient(hysteria2.ClientOptions{Context: ctx, Dialer: dialer, Logger: logger.NOP(), ServerAddress: endpoint, SendBPS: s.SendBPS, ReceiveBPS: s.ReceiveBPS, SalamanderPassword: s.SalamanderPassword, Password: secret, TLSConfig: &standardTLSConfig{config: config}, UDPDisabled: true})
		if err != nil {
			return fail(err)
		}
		return wrap(client.DialConn, func() error { return client.CloseWithError(net.ErrClosed) })
	case "tuic":
		identity := credentials.UUID
		if identity == "" {
			identity = probeidentity.UUID(secret)
		}
		id, err := uuid.Parse(identity)
		if err != nil {
			return fail(errors.New("invalid diagnostic identity"))
		}
		config.NextProtos = s.ALPN
		if len(config.NextProtos) == 0 {
			config.NextProtos = []string{"h3"}
		}
		client, err := tuic.NewClient(tuic.ClientOptions{Context: ctx, Dialer: dialer, ServerAddress: endpoint, UUID: id, Password: secret, CongestionControl: s.CongestionControl, TLSConfig: &standardTLSConfig{config: config}})
		if err != nil {
			return fail(err)
		}
		return wrap(client.DialConn, func() error { return client.CloseWithError(net.ErrClosed) })
	case "mieru":
		_, err := mierupattern.Parse(s.TrafficPattern)
		if err != nil {
			return fail(err)
		}
		var pattern *pb.TrafficPattern
		if s.TrafficPattern != "" {
			pattern, err = trafficpattern.Decode(s.TrafficPattern)
			if err != nil {
				return fail(err)
			}
		}
		transport := pb.TransportProtocol_TCP
		if s.Transport == "udp" {
			transport = pb.TransportProtocol_UDP
		} else if s.Transport != "tcp" {
			return fail(errors.New("invalid diagnostic transport"))
		}
		client := clientapi.NewClient()
		err = client.Store(&clientapi.ClientConfig{Profile: &pb.ClientProfile{ProfileName: proto.String("diagnostic"), TrafficPattern: pattern, User: &pb.User{Name: proto.String(username), Password: proto.String(secret)}, Servers: []*pb.ServerEndpoint{{IpAddress: proto.String(host), PortBindings: []*pb.PortBinding{{Port: proto.Int32(int32(port)), Protocol: transport.Enum()}}}}}})
		if err != nil {
			return fail(err)
		}
		if err = client.Start(); err != nil {
			return fail(err)
		}
		return wrap(func(request context.Context, destination M.Socksaddr) (net.Conn, error) {
			return client.DialContext(request, destination.TCPAddr())
		}, client.Stop)
	case "naive":
		// HTTP CONNECT uses Go's parser/serializer; padding uses the retained Naive codec.
		config.NextProtos = []string{"http/1.1"}
		return wrap(func(request context.Context, destination M.Socksaddr) (net.Conn, error) {
			conn, err := (&tls.Dialer{NetDialer: &dialer.Dialer, Config: config}).DialContext(request, "tcp", endpoint.String())
			if err != nil {
				return nil, err
			}
			stop := context.AfterFunc(ctx, func() { conn.Close() })
			stopRequest := context.AfterFunc(request, func() { conn.Close() })
			cleanup := func() { stop(); stopRequest(); conn.Close() }
			if deadline, ok := request.Deadline(); ok {
				conn.SetDeadline(deadline)
			}
			req := &http.Request{Method: http.MethodConnect, URL: &url.URL{Host: destination.String()}, Host: destination.String(), Header: make(http.Header)}
			req.Header.Set("Padding", codec.PaddingHeader())
			req.Header.Set("Proxy-Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(username+":"+secret)))
			if err = req.Write(conn); err != nil {
				cleanup()
				return nil, err
			}
			limited := &diagnosticHeaderReader{Reader: conn, remaining: 8192}
			reader := bufio.NewReader(limited)
			response, err := http.ReadResponse(reader, req)
			if err != nil || response.StatusCode != 200 || response.Header.Get("Padding") == "" {
				cleanup()
				return nil, errors.New("diagnostic authentication failed")
			}
			limited.unlimited = true
			return codec.NewConn(&diagnosticBufferedConn{Conn: conn, reader: reader, cleanup: cleanup}), nil
		}, func() error { return nil })
	default:
		return fail(errors.New("unsupported diagnostic protocol"))
	}
}

type diagnosticHeaderReader struct {
	io.Reader
	remaining int
	unlimited bool
}

func (r *diagnosticHeaderReader) Read(p []byte) (int, error) {
	if !r.unlimited {
		if r.remaining <= 0 {
			return 0, errors.New("diagnostic headers too large")
		}
		if len(p) > r.remaining {
			p = p[:r.remaining]
		}
	}
	n, err := r.Reader.Read(p)
	r.remaining -= n
	return n, err
}

type diagnosticBufferedConn struct {
	net.Conn
	reader  *bufio.Reader
	cleanup func()
}

func (c *diagnosticBufferedConn) Read(p []byte) (int, error) { return c.reader.Read(p) }
func (c *diagnosticBufferedConn) Close() error               { c.cleanup(); return nil }
