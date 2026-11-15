package core

import (
	"bytes"
	"context"
	"fmt"
	"github.com/google/uuid"
	"io"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"strings"
	"testing"
	"time"

	clientapi "github.com/enfein/mieru/v3/apis/client"
	api "github.com/enfein/mieru/v3/apis/common"
	"github.com/enfein/mieru/v3/apis/trafficpattern"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	"github.com/sagernet/sing/common/bufio"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/protocol/socks"
	"google.golang.org/protobuf/proto"
)

func TestMieruMembersAndRevocation(t *testing.T) {
	for _, variant := range []struct {
		transport string
		pattern   bool
	}{{"tcp", false}, {"udp", false}, {"tcp", true}, {"udp", true}} {
		transport := variant.transport
		t.Run(fmt.Sprintf("%s/pattern=%v", transport, variant.pattern), func(t *testing.T) {
			tcp, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { tcp.Close() })
			go func() {
				for {
					conn, err := tcp.Accept()
					if err != nil {
						return
					}
					go func() { defer conn.Close(); conn.SetDeadline(time.Now().Add(10 * time.Second)); io.Copy(conn, conn) }()
				}
			}()
			udp, err := net.ListenPacket("udp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { udp.Close() })
			go func() {
				data := make([]byte, 65535)
				for {
					n, peer, err := udp.ReadFrom(data)
					if err != nil {
						return
					}
					udp.WriteTo(data[:n], peer)
				}
			}()
			port := freeMieruTestPortRange(t, transport)
			accounts := []ProxyAccount{{ID: uuid.NewString(), Username: "alice-private-identity", Password: strings.Repeat("a", 64)}, {ID: uuid.NewString(), Username: "bob-private-identity", Password: strings.Repeat("b", 64)}}
			var pattern *pb.TrafficPattern
			if variant.pattern {
				pattern = &pb.TrafficPattern{Seed: proto.Int32(142)}
			}
			input := Mieru{Listen: "127.0.0.1", Port: port, PortEnd: port + 1, Transport: transport, Accounts: accounts}
			if pattern != nil {
				input.TrafficPattern = trafficpattern.Encode(pattern)
			}
			machineID, nodeID := uuid.NewString(), uuid.NewString()
			runtime := NewFleet(machineID, nil)
			apply := func(revision uint64, value Mieru) error {
				members := make([]nodeconfig.Member, len(value.Accounts))
				for i, account := range value.Accounts {
					members[i] = nodeconfig.Member{ID: account.ID, Username: account.Username, Password: account.Password}
				}
				return runtime.Apply(nodeconfig.Snapshot{MachineID: machineID, Revision: revision, Nodes: []nodeconfig.Node{{ID: nodeID, MachineID: machineID, Revision: revision, Settings: nodeconfig.Settings{TrafficPattern: value.TrafficPattern, Protocol: "mieru", Transport: value.Transport, Listen: value.Listen, Port: value.Port, ListenPortEnd: value.PortEnd, ServerPortEnd: value.PortEnd, Server: "node.example.invalid", ServerPort: value.Port}, Members: members}}})
			}
			sample := func() (Usage, error) { values, err := runtime.Samples(); return values[nodeID], err }
			if err := apply(1, input); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { runtime.Close() })
			if len(runtime.AppliedCertificates()) != 0 {
				t.Fatal("Mieru required a certificate")
			}
			connect := func(account ProxyAccount, destination net.Addr) (net.Conn, func(), error) {
				protocol := pb.TransportProtocol_TCP
				if transport == "udp" {
					protocol = pb.TransportProtocol_UDP
				}
				// Pin each identity to one endpoint: both range endpoints must carry real traffic.
				clientPort := port
				if account.Username == accounts[1].Username {
					clientPort++
				}
				client := clientapi.NewClient()
				err := client.Store(&clientapi.ClientConfig{Profile: &pb.ClientProfile{TrafficPattern: pattern, ProfileName: proto.String("test"), User: &pb.User{Name: proto.String(account.Username), Password: proto.String(account.Password)}, Servers: []*pb.ServerEndpoint{{IpAddress: proto.String("127.0.0.1"), PortBindings: []*pb.PortBinding{{Port: proto.Int32(int32(clientPort)), Protocol: protocol.Enum()}}}}}})
				if err != nil {
					return nil, func() {}, err
				}
				if err = client.Start(); err != nil {
					return nil, func() {}, err
				}
				ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
				conn, err := client.DialContext(ctx, destination)
				if err != nil {
					cancel()
					client.Stop()
					return nil, func() {}, err
				}
				conn.SetDeadline(time.Now().Add(4 * time.Second))
				stop := context.AfterFunc(ctx, func() { conn.Close() })
				return conn, func() { stop(); conn.Close(); cancel(); client.Stop() }, nil
			}
			transfer := func(account ProxyAccount) error {
				conn, close, err := connect(account, tcp.Addr())
				if err != nil {
					return err
				}
				defer close()
				payload := []byte("mieru member payload")
				if _, err = conn.Write(payload); err != nil {
					return err
				}
				result := make([]byte, len(payload))
				_, err = io.ReadFull(conn, result)
				if err == nil && string(result) != string(payload) {
					t.Fatal("TCP content changed")
				}
				return err
			}
			for _, account := range accounts {
				if err := transfer(account); err != nil {
					t.Fatal("TCP transfer", err)
				}
				conn, close, err := connect(account, udp.LocalAddr())
				if err != nil {
					t.Fatal("UDP association", err)
				}
				packets := api.NewUDPAssociateWrapper(api.NewPacketOverStreamTunnel(conn))
				payload := bytes.Repeat([]byte("x"), 8*1024)
				if _, err := packets.WriteTo(payload, udp.LocalAddr()); err != nil {
					close()
					t.Fatal(err)
				}
				data := make([]byte, 65535)
				n, _, err := packets.ReadFrom(data)
				close()
				if err != nil || string(data[:n]) != string(payload) {
					t.Fatal("UDP transfer", err)
				}
			}
			before, err := sample()
			if err != nil {
				t.Fatal(err)
			}
			if len(before.Members) != 2 {
				t.Fatal("missing per-member usage")
			}
			for _, member := range before.Members {
				if member.UploadBytes != 20+8*1024 || member.DownloadBytes != 20+8*1024 {
					t.Fatal("incorrect member counters", member)
				}
			}
			wrong := accounts[0]
			wrong.Password = "wrong-password"
			if err := transfer(wrong); err == nil {
				t.Fatal("wrong password accepted")
			}
			held, closeHeld, err := connect(accounts[0], tcp.Addr())
			if err != nil {
				t.Fatal(err)
			}
			defer closeHeld()
			if _, err = held.Write([]byte{1}); err != nil {
				t.Fatal(err)
			}
			if _, err = io.ReadFull(held, make([]byte, 1)); err != nil {
				t.Fatal(err)
			}
			input.Accounts = accounts[1:]
			if err := apply(2, input); err != nil {
				t.Fatal(err)
			}
			if _, err := held.Read(make([]byte, 1)); err == nil {
				t.Fatal("revoked existing stream remained open")
			}
			closeHeld()
			if err := transfer(accounts[0]); err == nil {
				t.Fatal("revoked member accepted")
			}
			if err := transfer(accounts[1]); err != nil {
				t.Fatal("remaining member rejected", err)
			}
			after, err := sample()
			if err != nil || after.Epoch == before.Epoch || len(after.Members) != 1 || after.Members[0].MemberID != accounts[1].ID {
				t.Fatal("replacement epoch or member set incorrect", err)
			}
			input.Accounts = nil
			if err := apply(3, input); err != nil {
				t.Fatal(err)
			}
			if runtime.State().CoreState != "stopped" {
				t.Fatal("empty audience left listener running")
			}
			input.Accounts = accounts[1:]
			if err := apply(4, input); err != nil {
				t.Fatal(err)
			}
			if err := transfer(accounts[1]); err != nil {
				t.Fatal("restored audience failed", err)
			}

		})
	}
}

// Exercise maximum UDP payload framing independently from the host UDP socket limit.
func TestMieruFullPacketFraming(t *testing.T) {
	payload := bytes.Repeat([]byte{0x5a}, 65507)
	for _, direction := range []string{"read", "write"} {
		t.Run(direction, func(t *testing.T) {
			left, right := net.Pipe()
			defer left.Close()
			defer right.Close()
			left.SetDeadline(time.Now().Add(3 * time.Second))
			right.SetDeadline(time.Now().Add(3 * time.Second))
			client := api.NewUDPAssociateWrapper(api.NewPacketOverStreamTunnel(left))
			server := socks.NewAssociatePacketConn(api.NewPacketOverStreamTunnel(right), M.Socksaddr{}, right)
			done := make(chan error, 1)
			if direction == "read" {
				go func() {
					_, err := client.WriteTo(payload, &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 53})
					left.Close()
					done <- err
				}()
				sink := &socksLargePacketSink{}
				count, err := bufio.CopyPacket(sink, &socksPacketBuffer{PacketConn: server})
				if err != io.EOF || count != int64(len(payload)) || !bytes.Equal(sink.payload, payload) {
					t.Fatal("full inbound frame failed", count, err)
				}
			} else {
				go func() {
					_, err := bufio.CopyPacket(server, &socksPacketBuffer{PacketConn: &socksLargePacketFixture{payload: payload}})
					right.Close()
					if err == io.EOF {
						err = nil
					}
					done <- err
				}()
				result := make([]byte, 65535)
				count, _, err := client.ReadFrom(result)
				if err != nil || !bytes.Equal(result[:count], payload) {
					t.Fatal("full outbound frame failed", count, err)
				}
			}
			if err := <-done; err != nil {
				t.Fatal(err)
			}
		})
	}
}
