package core

import (
	"context"
	"errors"
	"net"
	"testing"
	"time"

	"github.com/sagernet/sing/common/auth"
	"github.com/sagernet/sing/common/buf"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"github.com/sagernet/sing/protocol/socks"
	"github.com/sagernet/sing/protocol/socks/socks5"
)

type socksPacketObservation struct {
	user    string
	payload string
}

// This dependency-level test proves that the authenticated identity survives
// UDP dispatch before the library is integrated with the managed runtime.
type socksAttributionHandler struct {
	observations chan socksPacketObservation
	closed       chan string
}

func (h *socksAttributionHandler) NewConnection(_ context.Context, conn net.Conn, _ M.Metadata) error {
	return conn.Close()
}

func (h *socksAttributionHandler) NewPacketConnection(ctx context.Context, conn N.PacketConn, _ M.Metadata) error {
	user, ok := auth.UserFromContext[string](ctx)
	if !ok {
		return errors.New("missing authenticated identity")
	}
	defer func() { h.closed <- user }()
	defer conn.Close()
	for {
		packet := buf.NewPacket()
		destination, err := conn.ReadPacket(packet)
		if err != nil {
			packet.Release()
			return err
		}
		upstream, err := net.DialTimeout("udp", destination.String(), time.Second)
		if err != nil {
			packet.Release()
			return err
		}
		_ = upstream.SetDeadline(time.Now().Add(time.Second))
		_, err = upstream.Write(packet.Bytes())
		h.observations <- socksPacketObservation{user, string(packet.Bytes())}
		packet.Release()
		response := make([]byte, 2048)
		var count int
		if err == nil {
			count, err = upstream.Read(response)
		}
		upstream.Close()
		if err != nil {
			return err
		}
		output := buf.NewPacket()
		output.Resize(3+M.MaxSocksaddrLength, 0)
		_, _ = output.Write(response[:count])
		if err := conn.WritePacket(output, destination); err != nil {
			return err
		}
	}
}

func TestSingSocksUDPAuthenticatedAssociation(t *testing.T) {
	t.Run("dependency", func(t *testing.T) { testSingSocksAssociation(t, false) })
	t.Run("bound-peer", func(t *testing.T) { testSingSocksAssociation(t, true) })
}

func testSingSocksAssociation(t *testing.T, guarded bool) {
	echo, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { echo.Close() })
	go func() {
		payload := make([]byte, 2048)
		for {
			count, peer, err := echo.ReadFrom(payload)
			if err != nil {
				return
			}
			_, _ = echo.WriteTo(payload[:count], peer)
		}
	}()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	handler := &socksAttributionHandler{make(chan socksPacketObservation, 8), make(chan string, 8)}
	authenticator := auth.NewAuthenticator([]auth.User{{Username: "alice", Password: "alice-test-password"}, {Username: "bob", Password: "bob-test-password"}})
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				// Authentication errors may contain secrets. Never emit library errors.
				_ = handleSocksConnection(context.Background(), conn, authenticator, &socksPeerHandler{handler: handler, peer: conn.RemoteAddr(), guarded: guarded})
			}()
		}
	}()
	type association struct {
		user    string
		control net.Conn
		packets *socks.AssociatePacketConn
		bind    string
	}
	var associations []association
	for _, user := range []string{"alice", "bob"} {
		control, err := net.DialTimeout("tcp", listener.Addr().String(), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { control.Close() })
		_ = control.SetDeadline(time.Now().Add(3 * time.Second))
		response, err := socks.ClientHandshake5(control, socks5.CommandUDPAssociate, M.ParseSocksaddr("0.0.0.0:0"), user, user+"-test-password")
		if err != nil {
			t.Fatal("authenticated association failed")
		}
		udp, err := net.Dial("udp", response.Bind.String())
		if err != nil {
			t.Fatal(err)
		}
		packets := socks.NewAssociatePacketConn(udp, M.SocksaddrFromNet(echo.LocalAddr()), control)
		t.Cleanup(func() { packets.Close() })
		associations = append(associations, association{user, control, packets, response.Bind.String()})
	}
	if associations[0].bind == associations[1].bind {
		t.Fatal("associations share a UDP listener")
	}
	for _, connection := range associations {
		_ = connection.packets.SetDeadline(time.Now().Add(time.Second))
		message := connection.user + "-udp-payload"
		if _, err := connection.packets.Write([]byte(message)); err != nil {
			t.Fatal(err)
		}
		buffer := make([]byte, 2048)
		count, err := connection.packets.Read(buffer)
		if err != nil {
			t.Fatal(err)
		}
		if string(buffer[:count]) != message {
			t.Fatal("UDP response mismatch")
		}
		select {
		case observed := <-handler.observations:
			if observed.user != connection.user || observed.payload != message {
				t.Fatal("UDP identity crossed associations")
			}
		case <-time.After(time.Second):
			t.Fatal("missing UDP identity")
		}
	}
	// Characterize the pinned library's missing UDP endpoint binding. This same-IP sender never authenticated. An integration must
	// reject this packet before forwarding or accounting it to Alice.
	foreignUDP, err := net.DialUDP("udp", &net.UDPAddr{IP: net.ParseIP("127.0.0.1")}, mustResolveSocksUDP(t, associations[0].bind))
	if err != nil {
		t.Fatal(err)
	}
	foreign := socks.NewAssociatePacketConn(foreignUDP, M.SocksaddrFromNet(echo.LocalAddr()), nil)
	t.Cleanup(func() { foreign.Close() })
	_ = foreign.SetDeadline(time.Now().Add(time.Second))
	if _, err := foreign.Write([]byte("foreign-peer")); err != nil {
		t.Fatal(err)
	}
	_, foreignError := foreign.Read(make([]byte, 64))
	if guarded {
		if foreignError == nil {
			t.Fatal("unbound UDP sender accepted")
		}
		select {
		case <-handler.observations:
			t.Fatal("unbound UDP sender entered accounting")
		default:
		}
		// Rejected packets must not redirect the next legitimate response.
		_ = associations[0].packets.SetDeadline(time.Now().Add(time.Second))
		_, err = associations[0].packets.Write([]byte("still-alice"))
		if err != nil {
			t.Fatal(err)
		}
		payload := make([]byte, 64)
		count, err := associations[0].packets.Read(payload)
		if err != nil || string(payload[:count]) != "still-alice" {
			t.Fatal("legitimate association disrupted")
		}
		<-handler.observations
	} else {
		if foreignError != nil {
			t.Fatal("dependency behavior changed: inspect UDP peer admission")
		}
		select {
		case observed := <-handler.observations:
			if observed.user != "alice" || observed.payload != "foreign-peer" {
				t.Fatal("unexpected foreign-peer attribution")
			}
		case <-time.After(time.Second):
			t.Fatal("missing foreign-peer observation")
		}
	}
	for _, connection := range associations {
		connection.control.Close()
		select {
		case user := <-handler.closed:
			if user != connection.user {
				t.Fatal("wrong association closed")
			}
		case <-time.After(time.Second):
			t.Fatal("UDP association survived TCP close")
		}
		_ = connection.packets.SetDeadline(time.Now().Add(100 * time.Millisecond))
		_, _ = connection.packets.Write([]byte("after-close"))
		if _, err := connection.packets.Read(make([]byte, 32)); err == nil {
			t.Fatal("closed association still forwards")
		}
	}
	for _, password := range []string{"wrong-password", ""} {
		conn, err := net.DialTimeout("tcp", listener.Addr().String(), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		_ = conn.SetDeadline(time.Now().Add(time.Second))
		_, err = socks.ClientHandshake5(conn, socks5.CommandUDPAssociate, M.ParseSocksaddr("0.0.0.0:0"), "alice", password)
		conn.Close()
		if err == nil {
			t.Fatal("invalid credentials accepted")
		}
	}
}

func mustResolveSocksUDP(t *testing.T, address string) *net.UDPAddr {
	t.Helper()
	resolved, err := net.ResolveUDPAddr("udp", address)
	if err != nil {
		t.Fatal(err)
	}
	return resolved
}

// Per-connection adapter captures the authenticated transport's peer address.
type socksPeerHandler struct {
	handler *socksAttributionHandler
	peer    net.Addr
	guarded bool
}

func (h *socksPeerHandler) NewConnection(ctx context.Context, conn net.Conn, metadata M.Metadata) error {
	return h.handler.NewConnection(ctx, conn, metadata)
}
func (h *socksPeerHandler) NewPacketConnection(ctx context.Context, conn N.PacketConn, metadata M.Metadata) error {
	if h.guarded {
		bounded, err := bindSocksPackets(conn, h.peer, metadata.Destination)
		if err != nil {
			return err
		}
		conn = bounded
	}
	return h.handler.NewPacketConnection(ctx, conn, metadata)
}
