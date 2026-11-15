package core

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net"
	"slices"

	"github.com/sagernet/sing/common/auth"
	singbufio "github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"github.com/sagernet/sing/protocol/socks"
	"github.com/sagernet/sing/protocol/socks/socks5"
)

type socksConnectionHandler interface {
	N.TCPConnectionHandler
	N.UDPConnectionHandler
}

// Compose the library codecs without its eager 16 KiB first-datagram read.
// UDP binding and full-size buffers must be installed before reading payloads.
// Keep blocking ownership until the authenticated control connection closes.
func handleSocksConnection(ctx context.Context, conn net.Conn, authenticator *auth.Authenticator, handler socksConnectionHandler) error {
	reader := bufio.NewReader(conn)
	methods, err := socks5.ReadAuthRequest(reader)
	if err != nil {
		return errors.New("invalid SOCKS authentication request")
	}
	if authenticator == nil || !slices.Contains(methods.Methods, socks5.AuthTypeUsernamePassword) {
		_ = socks5.WriteAuthResponse(conn, socks5.AuthResponse{Method: socks5.AuthTypeNoAcceptedMethods})
		return errors.New("SOCKS authentication required")
	}
	if err := socks5.WriteAuthResponse(conn, socks5.AuthResponse{Method: socks5.AuthTypeUsernamePassword}); err != nil {
		return err
	}
	credentials, err := socks5.ReadUsernamePasswordAuthRequest(reader)
	verified := err == nil && authenticator.Verify(credentials.Username, credentials.Password)
	if !verified && err == nil {
		if dynamic, ok := handler.(interface{ verifyProbe(string, string) bool }); ok {
			verified = dynamic.verifyProbe(credentials.Username, credentials.Password)
		}
	}
	if !verified {
		_ = socks5.WriteUsernamePasswordAuthResponse(conn, socks5.UsernamePasswordAuthResponse{Status: 1})
		return errors.New("SOCKS authentication rejected")
	}
	if err := socks5.WriteUsernamePasswordAuthResponse(conn, socks5.UsernamePasswordAuthResponse{Status: socks5.UsernamePasswordStatusSuccess}); err != nil {
		return err
	}
	request, err := socks5.ReadRequest(reader)
	if err != nil {
		return errors.New("invalid SOCKS command")
	}
	ctx = auth.ContextWithUser(ctx, credentials.Username)
	metadata := M.Metadata{Source: M.SocksaddrFromNet(conn.RemoteAddr()), Destination: request.Destination}
	if guard, ok := handler.(interface {
		authorizeSOCKS(context.Context, byte, M.Socksaddr) error
	}); ok {
		if err := guard.authorizeSOCKS(ctx, request.Command, request.Destination); err != nil {
			_ = socks5.WriteResponse(conn, socks5.Response{ReplyCode: socks5.ReplyCodeNotAllowed, Bind: M.SocksaddrFromNet(conn.LocalAddr())})
			return err
		}
	}
	switch request.Command {
	case socks5.CommandConnect:
		// Preserve payload bytes a pipelined client already sent with its command.
		return handler.NewConnection(ctx, socks.NewLazyConn(&socksBufferedConn{Conn: conn, reader: reader}, socks5.Version), metadata)
	case socks5.CommandUDPAssociate:
		address := M.SocksaddrFromNet(conn.LocalAddr())
		address.Port = 0
		packet, err := (&net.ListenConfig{}).ListenPacket(ctx, M.NetworkFromNetAddr("udp", address.Addr), address.String())
		if err != nil {
			return errors.New("SOCKS packet listener unavailable")
		}
		defer packet.Close()
		if err := socks5.WriteResponse(conn, socks5.Response{ReplyCode: socks5.ReplyCodeSuccess, Bind: M.SocksaddrFromNet(packet.LocalAddr())}); err != nil {
			return err
		}
		association := socks.NewAssociatePacketConn(singbufio.NewServerPacketConn(packet), request.Destination, conn)
		done := make(chan struct{})
		go func() {
			defer close(done)
			defer association.Close()
			_ = handler.NewPacketConnection(ctx, association, metadata)
		}()
		_, _ = io.Copy(io.Discard, reader)
		_ = association.Close()
		<-done
		return nil
	default:
		_ = socks5.WriteResponse(conn, socks5.Response{ReplyCode: socks5.ReplyCodeUnsupported})
		return errors.New("unsupported SOCKS command")
	}
}

// Retain buffered command-adjacent payload while delegating deadlines and close.
type socksBufferedConn struct {
	net.Conn
	reader *bufio.Reader
}

func (c *socksBufferedConn) Read(data []byte) (int, error) { return c.reader.Read(data) }
