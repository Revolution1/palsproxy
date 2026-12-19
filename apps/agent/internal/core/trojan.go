// Package core adapts the official Xray core without accepting arbitrary core configuration.
package core

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/json"
	"errors"
	"net/netip"
	"palsproxy/agent/internal/multiplexconfig"
	"palsproxy/agent/internal/nodeconfig"
	"palsproxy/agent/internal/xhttpconfig"
	"regexp"
	"strings"
	"time"

	_ "github.com/xtls/xray-core/app/dispatcher"
	_ "github.com/xtls/xray-core/app/log"
	_ "github.com/xtls/xray-core/app/policy"
	_ "github.com/xtls/xray-core/app/proxyman/inbound"
	_ "github.com/xtls/xray-core/app/proxyman/outbound"
	_ "github.com/xtls/xray-core/app/stats"
	"github.com/xtls/xray-core/common/session"
	xray "github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/infra/conf/serial"
	_ "github.com/xtls/xray-core/proxy/freedom"
	_ "github.com/xtls/xray-core/proxy/trojan"
	_ "github.com/xtls/xray-core/transport/internet/tcp"
	_ "github.com/xtls/xray-core/transport/internet/tls"
	"palsproxy/agent/internal/control"
)

type Member struct {
	ID       string
	Password string
}

// TLSNode contains shared TCP/TLS transport and member credentials.
type TLSNode struct {
	Multiplex                       *multiplexconfig.Options
	ECHServerKeys                   string // Private keyset; never part of public connection settings.
	XHTTPExtra                      xhttpconfig.Extra
	H2Hosts                         []string
	H2Path, H2Host                  string
	XHTTPPath, XHTTPHost, XHTTPMode string
	Network                         string
	WebSocketPath                   string
	WebSocketHost                   string
	GRPCServiceName                 string
	HTTPUpgradePath                 string
	HTTPUpgradeHost                 string
	Listen                          string
	Port                            uint16
	ServerName                      string
	Reality                         *Reality // Private transport settings.
	DisableTLS                      bool     // Explicit opt-in for VMess/standard VLESS only.
	Certificate, PrivateKey         []byte
	Roots                           *x509.CertPool // nil means system trust; private roots only from local operator configuration.
	Members                         []Member
}

type Trojan = TLSNode

var memberID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)

type Instance struct {
	changeUsers func([]nodeconfig.Member, []nodeconfig.Member, func() error) error
	observer    observerSlot
	*xray.Instance
	cancel       context.CancelFunc
	accountProxy *accountProxyServer
	probeServer  *accountProxyServer
	muxServer    *accountProxyServer
}

func (i *Instance) Close() error {
	i.cancel()
	if i.accountProxy != nil {
		return i.accountProxy.Close()
	}
	if i.muxServer != nil {
		i.muxServer.streamMu.Lock()
		i.muxServer.closing = true
		i.muxServer.streamMu.Unlock()
		err := i.Instance.Close()
		i.muxServer.workers.Wait()
		return err
	}
	return i.Instance.Close()
}

// StartTrojan validates credentials and TLS before opening the listener. It does
// not prove public reachability. Caller owns Close and configuration revisions.
func StartTrojan(input Trojan) (*Instance, error) {
	clients, err := memberClients(input.Listen, input.Port, input.Members)
	if err != nil {
		return nil, err
	}
	return startTLSNode(input, "trojan", clients)
}

func startTLSNode(input TLSNode, protocol string, clients []map[string]any) (*Instance, error) {
	return startTLSNodeSettings(input, protocol, map[string]any{"clients": clients})
}

func startTLSNodeSettings(input TLSNode, protocol string, settings map[string]any) (*Instance, error) {
	if input.ECHServerKeys != "" && (input.DisableTLS || input.Reality != nil) {
		return nil, errors.New("ECH requires TLS transport")
	}
	if input.Reality != nil {
		if input.DisableTLS || (protocol != "trojan" && protocol != "vless") {
			return nil, errors.New("invalid Reality transport protocol")
		}
		stream, err := realityStream(input, *input.Reality)
		if err != nil {
			return nil, err
		}
		return startNodeSettings(input.Listen, input.Port, protocol, settings, stream, input.Multiplex)
	}
	if input.DisableTLS {
		if (protocol != "vmess" && protocol != "vless") || input.ServerName != "" || len(input.Certificate) > 0 || len(input.PrivateKey) > 0 || input.Roots != nil {
			return nil, errors.New("invalid plaintext transport settings")
		}
	} else if _, err := control.ValidateCertificate(input.Certificate, input.PrivateKey, input.ServerName, input.Roots, time.Now()); err != nil {
		return nil, err
	}
	stream, err := tlsStream(input)
	if err != nil {
		return nil, err
	}
	return startNodeSettings(input.Listen, input.Port, protocol, settings, stream, input.Multiplex)
}

func startNodeSettings(listen string, port uint16, protocol string, settings, stream map[string]any, multiplex ...*multiplexconfig.Options) (*Instance, error) {
	return startConfiguredCore(managedCoreConfig([]any{map[string]any{
		"tag": "managed-" + protocol, "listen": listen, "port": port, "protocol": protocol, "settings": settings, "streamSettings": stream,
	}}), multiplex...)
}

// Single and per-member listeners share the same policy, counters and outbound.
func managedCoreConfig(inbounds []any) map[string]any {
	return map[string]any{
		"log":       map[string]any{"loglevel": "none", "access": "none", "error": "none"},
		"stats":     map[string]any{},
		"policy":    map[string]any{"levels": map[string]any{"0": map[string]any{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}}},
		"inbounds":  inbounds,
		"outbounds": []any{map[string]any{"protocol": "freedom", "tag": "direct"}},
	}
}

func startConfiguredCore(config map[string]any, multiplex ...*multiplexconfig.Options) (*Instance, error) {
	data, err := json.Marshal(config)
	if err != nil {
		return nil, errors.New("unable to encode node configuration")
	}
	parsed, err := serial.LoadJSONConfig(bytes.NewReader(data))
	if err != nil {
		return nil, errors.New("unable to validate node configuration")
	}
	ctx, cancel := context.WithCancel(context.Background())
	result := &Instance{cancel: cancel}
	ctx = session.ContextWithConnectionObserver(ctx, result.observer.notify)
	instance, err := xray.NewWithContext(ctx, parsed)
	if err != nil {
		cancel()
		return nil, errors.New("unable to initialize proxy core")
	}
	result.Instance = instance
	if err := attachXrayProbes(ctx, result, config); err != nil {
		cancel()
		instance.Close()
		return nil, errors.New("unable to initialize diagnostic identities")
	}
	if len(multiplex) > 1 {
		cancel()
		instance.Close()
		return nil, errors.New("invalid multiplex settings")
	}
	if len(multiplex) == 1 && multiplex[0] != nil {
		if err := attachMultiplex(ctx, result, multiplex[0]); err != nil {
			cancel()
			instance.Close()
			return nil, err
		}
	}
	if err := instance.Start(); err != nil {
		cancel()
		instance.Close()
		return nil, errors.New("unable to start proxy listener")
	}
	return result, nil
}

func memberClients(listen string, port uint16, members []Member) ([]map[string]any, error) {
	return memberClientsMatching(listen, port, members, func(password string) bool {
		return len(password) >= 32 && len(password) <= 128 && !strings.ContainsAny(password, "\r\n\x00")
	})
}

func memberClientsMatching(listen string, port uint16, members []Member, validPassword func(string) bool) ([]map[string]any, error) {
	address, err := netip.ParseAddr(listen)
	if err != nil || address.Zone() != "" || port == 0 || len(members) > 1000 {
		return nil, errors.New("invalid listener or member limit")
	}
	ids, passwords := map[string]bool{}, map[string]bool{}
	clients := make([]map[string]any, 0, len(members))
	for _, member := range members {
		if !memberID.MatchString(member.ID) || !validPassword(member.Password) || ids[member.ID] || passwords[member.Password] {
			return nil, errors.New("invalid or duplicate member credentials")
		}
		ids[member.ID], passwords[member.Password] = true, true
		clients = append(clients, map[string]any{"email": member.ID, "password": member.Password, "level": 0})
	}
	return clients, nil
}
