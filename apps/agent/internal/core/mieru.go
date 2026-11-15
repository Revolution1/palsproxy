package core

import (
	"context"
	"errors"
	"fmt"
	"net"
	"palsproxy/agent/internal/mierupattern"

	api "github.com/enfein/mieru/v3/apis/common"
	"github.com/enfein/mieru/v3/apis/model"
	"github.com/enfein/mieru/v3/pkg/appctl/appctlcommon"
	pb "github.com/enfein/mieru/v3/pkg/appctl/appctlpb"
	mierucommon "github.com/enfein/mieru/v3/pkg/common"
	mierulog "github.com/enfein/mieru/v3/pkg/log"
	"github.com/enfein/mieru/v3/pkg/protocol"
	"github.com/sagernet/sing/common/auth"
	M "github.com/sagernet/sing/common/metadata"
	"github.com/sagernet/sing/protocol/socks"
	"github.com/sagernet/sing/protocol/socks/socks5"
	"google.golang.org/protobuf/proto"
)

type Mieru struct {
	TrafficPattern string
	PortEnd        uint16
	Listen         string
	Port           uint16
	Transport      string
	Accounts       []ProxyAccount
}

func StartMieru(input Mieru) (*Instance, error) {
	pattern, err := mierupattern.Parse(input.TrafficPattern)
	if err != nil {
		return nil, err
	}
	if len(input.Accounts) == 0 {
		return nil, errors.New("Mieru requires authenticated accounts")
	}
	transport := pb.TransportProtocol_TCP
	switch input.Transport {
	case "tcp":
	case "udp":
		transport = pb.TransportProtocol_UDP
	default:
		return nil, errors.New("unsupported Mieru transport")
	}
	members, _, accounts, err := prepareProxyAccounts(input.Accounts, "Mieru")
	if err != nil {
		return nil, err
	}
	if _, err = memberClients(input.Listen, input.Port, members); err != nil {
		return nil, err
	}
	users := make([]*pb.User, len(input.Accounts))
	for i, account := range input.Accounts {
		users[i] = &pb.User{Name: proto.String(account.Username), Password: proto.String(account.Password)}
	}
	end := input.PortEnd
	if end == 0 {
		end = input.Port
	}
	if end < input.Port || end-input.Port >= 64 {
		return nil, errors.New("invalid Mieru port range")
	}
	bindings, err := appctlcommon.FlatPortBindings([]*pb.PortBinding{{PortRange: proto.String(fmt.Sprintf("%d-%d", input.Port, end)), Protocol: transport.Enum()}})
	if err != nil {
		return nil, errors.New("invalid Mieru port range")
	}
	endpoints, err := appctlcommon.AddrPortToUnderlayProperties(input.Listen, bindings, mierucommon.DefaultMTU)
	if err != nil {
		return nil, errors.New("invalid Mieru listener")
	}
	listeners, err := bindMieruListeners(input, end)
	if err != nil {
		return nil, errors.New("unable to bind Mieru listener range")
	}
	mierulog.SetFormatter(&mierulog.NilFormatter{})
	// Own each accepted session before parsing its request, so malformed or slow
	// requests cannot serialize Accept or escape the shared cancellation lifecycle.
	mux := protocol.NewMux(false).SetTrafficPattern(pattern).SetStreamListenerFactory(listeners).SetPacketListenerFactory(listeners).SetServerUsers(appctlcommon.UserListToMap(users)).SetEndpoints(endpoints)
	if err = mux.Start(); err != nil {
		listeners.Close()
		mux.Close()
		return nil, errors.New("unable to start Mieru listener")
	}
	ctx, cancelContext := context.WithCancel(context.Background())
	cancel := func() { listeners.Close(); cancelContext() }
	server := &accountProxyServer{ctx: ctx, cancel: cancel, accounts: accounts, listener: mux}
	base := make([]auth.User, len(input.Accounts))
	for i, u := range input.Accounts {
		base[i] = auth.User{Username: u.Username, Password: u.Password}
	}
	server.configureProbeUsers(base, func(values []auth.User) error {
		next := make([]*pb.User, len(values))
		for i, u := range values {
			next[i] = &pb.User{Name: proto.String(u.Username), Password: proto.String(u.Password)}
		}
		mux.SetServerUsers(appctlcommon.UserListToMap(next))
		return nil
	})
	server.workers.Add(1)
	go server.accept(func(conn net.Conn) { serveMieru(server, conn) })
	return &Instance{cancel: cancel, accountProxy: server}, nil
}

func serveMieru(server *accountProxyServer, conn net.Conn) {
	identity, ok := conn.(api.UserContext)
	if !ok {
		return
	}
	request := new(model.Request)
	if err := request.ReadFromSocks5(conn); err != nil {
		return
	}
	username := identity.UserName()
	if server.account(username) == nil {
		return
	}
	ctx := auth.ContextWithUser(server.ctx, username)
	destination := M.ParseSocksaddr(request.DstAddr.String())
	forward := &accountProxyForwarder{server: server, control: conn}
	switch request.Command {
	case socks5.CommandConnect:
		_ = forward.NewConnection(ctx, socks.NewLazyConn(conn, socks5.Version), M.Metadata{Source: M.SocksaddrFromNet(conn.RemoteAddr()), Destination: destination})
	case socks5.CommandUDPAssociate:
		if err := socks5.WriteResponse(conn, socks5.Response{ReplyCode: socks5.ReplyCodeSuccess, Bind: M.SocksaddrFromNet(conn.LocalAddr())}); err != nil {
			return
		}
		packets := socks.NewAssociatePacketConn(api.NewPacketOverStreamTunnel(conn), destination, conn)
		defer packets.Close()
		_ = forward.forwardPackets(ctx, packets)
	default:
		_ = socks5.WriteResponse(conn, socks5.Response{ReplyCode: socks5.ReplyCodeUnsupported})
	}
}

func (r *Runtime) ApplyMieru(revision uint64, input Mieru) error {
	members := make([]Member, len(input.Accounts))
	for i, account := range input.Accounts {
		members[i] = Member{ID: account.ID, Password: account.Password}
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartMieru(input) })
}
