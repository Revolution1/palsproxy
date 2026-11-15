package core

import (
	"bytes"
	"errors"
	"net"
	"net/netip"
	"sync"

	"github.com/sagernet/sing/common"
	"github.com/sagernet/sing/common/buf"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
	"github.com/sagernet/sing/protocol/socks"
)

// bindSocksPackets retains the library framing and association lifecycle while
// enforcing the authenticated TCP peer and a stable UDP return endpoint.
func bindSocksPackets(connection N.PacketConn, controlPeer net.Addr, requested M.Socksaddr) (N.PacketConn, error) {
	association, ok := connection.(*socks.AssociatePacketConn)
	if !ok {
		return nil, errors.New("unsupported SOCKS packet connection")
	}
	server, ok := association.Upstream().(common.WithUpstream)
	if !ok {
		return nil, errors.New("SOCKS packet transport unavailable")
	}
	raw, ok := server.Upstream().(net.PacketConn)
	if !ok {
		return nil, errors.New("SOCKS packet socket unavailable")
	}
	peer := M.SocksaddrFromNet(controlPeer).Unwrap()
	if !peer.IsIP() {
		return nil, errors.New("invalid SOCKS control peer")
	}
	if requested.IsFqdn() || requested.IsIP() && !requested.Addr.IsUnspecified() && requested.Addr.Unmap() != peer.Addr {
		return nil, errors.New("SOCKS UDP peer differs from control peer")
	}
	bound := &socksBoundSocket{PacketConn: raw, address: peer.Addr, port: requested.Port}
	return socks.NewAssociatePacketConn(bound, requested, association), nil
}

type socksBoundSocket struct {
	net.PacketConn
	mu      sync.Mutex
	address netip.Addr
	port    uint16
}

func (s *socksBoundSocket) Read(data []byte) (int, error) {
	for {
		count, sender, err := s.PacketConn.ReadFrom(data)
		if err != nil {
			return 0, err
		}
		// Unsupported fragments and malformed frames cannot claim an association.
		if count < 4 || data[0] != 0 || data[1] != 0 || data[2] != 0 {
			continue
		}
		destination, parseError := M.SocksaddrSerializer.ReadAddrPort(bytes.NewReader(data[3:count]))
		if parseError != nil || !destination.IsValid() || destination.Port == 0 {
			continue
		}
		peer := M.SocksaddrFromNet(sender).Unwrap()
		if peer.Addr != s.address {
			continue
		}
		s.mu.Lock()
		if s.port == 0 {
			s.port = peer.Port
		}
		accepted := peer.Port == s.port
		s.mu.Unlock()
		if accepted {
			return count, nil
		}
	}
}

func (s *socksBoundSocket) Write(data []byte) (int, error) {
	s.mu.Lock()
	port := s.port
	s.mu.Unlock()
	if port == 0 {
		return 0, errors.New("SOCKS UDP peer is not bound")
	}
	return s.PacketConn.WriteTo(data, net.UDPAddrFromAddrPort(netip.AddrPortFrom(s.address, port)))
}

func (s *socksBoundSocket) RemoteAddr() net.Addr {
	s.mu.Lock()
	defer s.mu.Unlock()
	return net.UDPAddrFromAddrPort(netip.AddrPortFrom(s.address, s.port))
}

// The dependency defaults to 16 KiB UDP buffers. Supply its read-wait interface
// with full datagram capacity in both directions, including framing headroom.
type socksPacketBuffer struct {
	N.PacketConn
	options N.ReadWaitOptions
}

func (c *socksPacketBuffer) InitializeReadWaiter(options N.ReadWaitOptions) bool {
	options.MTU = 65535
	c.options = options
	return false
}
func (c *socksPacketBuffer) WaitReadPacket() (*buf.Buffer, M.Socksaddr, error) {
	packet := c.options.NewPacketBuffer()
	destination, err := c.PacketConn.ReadPacket(packet)
	if err != nil {
		packet.Release()
		return nil, M.Socksaddr{}, err
	}
	c.options.PostReturn(packet)
	return packet, destination, nil
}
func (c *socksPacketBuffer) FrontHeadroom() int { return N.CalculateFrontHeadroom(c.PacketConn) }
