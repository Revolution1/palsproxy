package core

import (
	"bytes"
	"io"
	"net"
	"net/netip"
	"testing"

	"github.com/sagernet/sing/common/buf"
	"github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	N "github.com/sagernet/sing/common/network"
)

type socksWirePacket struct {
	data []byte
	peer *net.UDPAddr
}
type socksWireFixture struct {
	net.PacketConn
	packets []socksWirePacket
	sentTo  net.Addr
}

func (s *socksWireFixture) ReadFrom(data []byte) (int, net.Addr, error) {
	if len(s.packets) == 0 {
		return 0, nil, io.EOF
	}
	next := s.packets[0]
	s.packets = s.packets[1:]
	return copy(data, next.data), next.peer, nil
}
func (s *socksWireFixture) WriteTo(data []byte, peer net.Addr) (int, error) {
	s.sentTo = peer
	return len(data), nil
}

func TestSOCKSPacketAdmissionBeforeBinding(t *testing.T) {
	trusted := &net.UDPAddr{IP: net.ParseIP("127.0.0.1"), Port: 10001}
	otherPort := &net.UDPAddr{IP: net.ParseIP("127.0.0.1"), Port: 10002}
	otherIP := &net.UDPAddr{IP: net.ParseIP("192.0.2.1"), Port: 10001}
	valid := []byte{0, 0, 0, 1, 127, 0, 0, 1, 0, 53, 42}
	fragment := bytes.Clone(valid)
	fragment[2] = 1
	reserved := bytes.Clone(valid)
	reserved[0] = 1
	malformed := []byte{0, 0, 0, 1, 127}
	raw := &socksWireFixture{packets: []socksWirePacket{
		{valid, otherIP}, {fragment, otherPort}, {reserved, otherPort}, {malformed, otherPort},
		{valid, trusted}, {valid, otherPort}, {valid, trusted},
	}}
	bounded := &socksBoundSocket{PacketConn: raw, address: netip.MustParseAddr("127.0.0.1")}
	for index := 0; index < 2; index++ {
		packet := make([]byte, 64)
		n, err := bounded.Read(packet)
		if err != nil || !bytes.Equal(packet[:n], valid) {
			t.Fatal("valid association disrupted", err)
		}
		if bounded.RemoteAddr().String() != trusted.String() {
			t.Fatal("invalid sender claimed association")
		}
		if _, err := bounded.Write(valid); err != nil || raw.sentTo.String() != trusted.String() {
			t.Fatal("response redirected")
		}
	}
	if len(raw.packets) != 0 {
		t.Fatal("unexpected packet admission order")
	}
}

type socksLargePacketFixture struct {
	N.PacketConn
	payload []byte
}

func (s *socksLargePacketFixture) ReadPacket(packet *buf.Buffer) (M.Socksaddr, error) {
	if s.payload == nil {
		return M.Socksaddr{}, io.EOF
	}
	if packet.FreeLen() < len(s.payload) {
		return M.Socksaddr{}, io.ErrShortBuffer
	}
	_, err := packet.Write(s.payload)
	s.payload = nil
	return M.ParseSocksaddr("127.0.0.1:53"), err
}

type socksLargePacketSink struct{ payload []byte }

func (s *socksLargePacketSink) FrontHeadroom() int { return 3 + M.MaxSocksaddrLength }
func (s *socksLargePacketSink) WritePacket(packet *buf.Buffer, destination M.Socksaddr) error {
	defer packet.Release()
	s.payload = bytes.Clone(packet.Bytes())
	packet.ExtendHeader(s.FrontHeadroom())
	return nil
}

func TestSOCKSFullDatagramCopyCapacity(t *testing.T) {
	payload := bytes.Repeat([]byte{0x5a}, 65507)
	source := &socksPacketBuffer{PacketConn: &socksLargePacketFixture{payload: payload}}
	sink := &socksLargePacketSink{}
	count, err := bufio.CopyPacket(sink, source)
	if err != io.EOF || count != int64(len(payload)) || !bytes.Equal(sink.payload, payload) {
		t.Fatalf("full packet copy failed: size=%d error=%v", count, err)
	}
}
