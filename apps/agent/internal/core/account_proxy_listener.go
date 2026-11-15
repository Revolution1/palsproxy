package core

import (
	"context"
	"crypto/tls"
	"errors"
	"github.com/sagernet/sing/common/auth"
	"net"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/probeidentity"
	"strconv"
	"time"
)

type accountProxyConfig struct {
	Probe     *probeidentity.Profile
	Transport TLSNode
	TLS       bool
	Accounts  []ProxyAccount
}

func startAccountProxy(input accountProxyConfig, protocol string, serve func(*accountProxyServer, net.Conn, *auth.Authenticator)) (*Instance, error) {
	transport := input.Transport
	if (len(input.Accounts) == 0 && input.Probe == nil) || len(transport.Members) != 0 {
		return nil, errors.New(protocol + " requires explicit authenticated accounts")
	}
	if transport.Network != "" && transport.Network != "tcp" || transport.WebSocketPath != "" || transport.WebSocketHost != "" {
		return nil, errors.New(protocol + " requires TCP transport")
	}
	members, users, accounts, err := prepareProxyAccounts(input.Accounts, protocol)
	if err != nil {
		return nil, err
	}
	if input.Probe != nil {
		profile := *input.Probe
		if err := profile.Validate(time.Now()); err != nil {
			return nil, err
		}
		for _, member := range members {
			if member.ID == profile.ID || member.Password == profile.Password {
				return nil, errors.New("probe identity overlaps a member")
			}
		}
		if accounts[profile.Username] != nil {
			return nil, errors.New("probe credentials overlap a member")
		}
		if profile.Active(time.Now()) {
			users = append(users, auth.User{Username: profile.Username, Password: profile.Password})
			accounts[profile.Username] = &memberProxyCounter{id: profile.ID, probe: &profile, peers: make(map[string]int)}
			members = append(members, Member{ID: profile.ID, Password: profile.Password})
		}
	}
	if _, err := memberClients(transport.Listen, transport.Port, members); err != nil {
		return nil, err
	}
	var tlsConfig *tls.Config
	if input.TLS {
		if _, err := control.ValidateCertificate(transport.Certificate, transport.PrivateKey, transport.ServerName, transport.Roots, time.Now()); err != nil {
			return nil, err
		}
		certificate, err := tls.X509KeyPair(transport.Certificate, transport.PrivateKey)
		if err != nil {
			return nil, errors.New("invalid " + protocol + " certificate")
		}
		tlsConfig = &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{certificate}}
	} else if transport.ServerName != "" || len(transport.Certificate) != 0 || len(transport.PrivateKey) != 0 || transport.Roots != nil {
		return nil, errors.New("plain " + protocol + " cannot include TLS material")
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(transport.Listen, strconv.Itoa(int(transport.Port))))
	if err != nil {
		return nil, errors.New("unable to start " + protocol + " listener")
	}
	if tlsConfig != nil {
		listener = tls.NewListener(listener, tlsConfig)
	}
	ctx, cancel := context.WithCancel(context.Background())
	server := &accountProxyServer{listener: listener, ctx: ctx, cancel: cancel, accounts: accounts}
	server.workers.Add(1)
	authenticator := auth.NewAuthenticator(users)
	server.configuredAuthenticator = authenticator
	go server.accept(func(conn net.Conn) {
		serve(server, conn, authenticator)
	})
	return &Instance{cancel: cancel, accountProxy: server}, nil
}

func prepareProxyAccounts(provided []ProxyAccount, protocol string) ([]Member, []auth.User, map[string]*memberProxyCounter, error) {
	members := make([]Member, len(provided))
	users := make([]auth.User, len(provided))
	accounts := make(map[string]*memberProxyCounter, len(provided))
	for index, account := range provided {
		if !memberID.MatchString(account.Username) || len(account.Username) < 16 || account.Username == account.ID || accounts[account.Username] != nil {
			return nil, nil, nil, errors.New("invalid or duplicate " + protocol + " username")
		}
		members[index] = Member{ID: account.ID, Password: account.Password}
		users[index] = auth.User{Username: account.Username, Password: account.Password}
		accounts[account.Username] = &memberProxyCounter{id: account.ID, peers: make(map[string]int)}
	}
	return members, users, accounts, nil
}
