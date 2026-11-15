package core

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"palsproxy/agent/internal/nodeconfig"
	"strings"

	xnet "github.com/xtls/xray-core/common/net"
	xray "github.com/xtls/xray-core/core"
)

// DiagnosticConnection contains only connection settings and public client keys.
// The executor binds it to an operator-registered endpoint before using it.
type DiagnosticConnection struct {
	ECHConfigList    string              `json:"ech_config_list,omitempty"`
	Settings         nodeconfig.Settings `json:"settings"`
	VlessEncryption  string              `json:"vless_encryption,omitempty"`
	RealityPublicKey string              `json:"reality_public_key,omitempty"`
}
type DiagnosticClient struct{ instance *Instance }

func (c *DiagnosticClient) Close() error { return c.instance.Close() }
func (c *DiagnosticClient) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	if network != "tcp" {
		return nil, errors.New("diagnostic datagrams disabled")
	}
	destination, err := xnet.ParseDestination("tcp:" + address)
	if err != nil {
		return nil, errors.New("invalid diagnostic destination")
	}
	return xray.Dial(ctx, c.instance.Instance, destination)
}

// NewDiagnosticClient delegates authentication and transports to the same locked
// Xray core as the server. It never implements a separate wire handshake.
func NewDiagnosticClient(connection DiagnosticConnection, pinnedHost string, port uint16, secret string, rootPEM []byte) (*DiagnosticClient, error) {
	s := connection.Settings
	if (s.ECH != nil) != (connection.ECHConfigList != "") || (s.ECH != nil && (s.Security == "none" || s.Security == "reality" || (s.Protocol != "trojan" && s.Protocol != "vmess" && s.Protocol != "vless"))) {
		return nil, errors.New("diagnostic ECH configuration unavailable")
	}
	var settings map[string]any
	switch s.Protocol {
	case "vmess", "vless":
		encryption := "none"
		if s.Protocol == "vless" && connection.VlessEncryption != "" {
			encryption = connection.VlessEncryption
		}
		settings = map[string]any{"vnext": []any{map[string]any{"address": pinnedHost, "port": port, "users": []any{map[string]any{"id": secret, "security": "auto", "encryption": encryption, "flow": s.Flow}}}}}
	case "trojan":
		settings = map[string]any{"servers": []any{map[string]any{"address": pinnedHost, "port": port, "password": secret}}}
	case "shadowsocks":
		if s.Cipher != "aes-128-gcm" && s.Cipher != "aes-256-gcm" && s.Cipher != "chacha20-ietf-poly1305" {
			return nil, errors.New("unsupported diagnostic cipher")
		}
		settings = map[string]any{"servers": []any{map[string]any{"address": pinnedHost, "port": port, "password": secret, "method": s.Cipher}}}
	default:
		return nil, errors.New("unsupported diagnostic protocol")
	}
	network := s.Network
	if network == "" {
		network = "tcp"
	}
	stream := map[string]any{"network": network, "security": "none"}
	if s.Protocol != "shadowsocks" && s.Security != "none" {
		if s.Security == "reality" {
			stream["security"] = "reality"
			stream["realitySettings"] = map[string]any{"serverName": s.ServerName, "fingerprint": "chrome", "publicKey": connection.RealityPublicKey, "shortId": s.RealityShortID}
		} else {
			tls := map[string]any{"serverName": s.ServerName, "minVersion": "1.2"}
			if connection.ECHConfigList != "" {
				tls["minVersion"] = "1.3"
				tls["echConfigList"] = connection.ECHConfigList
			}
			if len(rootPEM) > 0 {
				tls["certificates"] = []any{map[string]any{"usage": "verify", "certificate": strings.Split(string(rootPEM), "\n")}}
			}
			stream["security"] = "tls"
			stream["tlsSettings"] = tls
		}
	}
	switch network {
	case "tcp":
	case "ws":
		stream["wsSettings"] = map[string]any{"path": s.WebSocketPath, "host": s.WebSocketHost}
	case "grpc":
		service := strings.Split(s.GRPCServiceName, "|")[0]
		if service == "" {
			service = "GunService"
		}
		stream["grpcSettings"] = map[string]any{"serviceName": service}
	case "httpupgrade":
		stream["httpupgradeSettings"] = map[string]any{"path": s.HTTPUpgradePath, "host": s.HTTPUpgradeHost}
	case "h2":
		hosts := s.H2Hosts
		if len(hosts) == 0 && s.H2Host != "" {
			hosts = []string{s.H2Host}
		}
		stream["httpSettings"] = map[string]any{"path": s.H2Path, "host": hosts}
	case "xhttp":
		params := map[string]any{"path": s.XHTTPPath, "host": s.XHTTPHost, "mode": s.XHTTPMode}
		if s.XHTTPExtra != nil {
			params["extra"] = s.XHTTPExtra
		}
		stream["xhttpSettings"] = params
	default:
		return nil, errors.New("unsupported diagnostic transport")
	}
	instance, err := startConfiguredCore(map[string]any{"log": map[string]any{"loglevel": "none", "access": "none", "error": "none"}, "outbounds": []any{map[string]any{"protocol": s.Protocol, "settings": settings, "streamSettings": stream}}})
	if err != nil {
		return nil, errors.New("diagnostic client configuration unavailable")
	}
	return &DiagnosticClient{instance: instance}, nil
}

func CloneDiagnosticConnection(value *DiagnosticConnection) (DiagnosticConnection, error) {
	if value == nil {
		return DiagnosticConnection{}, errors.New("diagnostic connection missing")
	}
	data, err := json.Marshal(value)
	if err != nil || len(data) > 65536 {
		return DiagnosticConnection{}, errors.New("diagnostic connection invalid")
	}
	var result DiagnosticConnection
	if json.Unmarshal(data, &result) != nil {
		return result, errors.New("diagnostic connection invalid")
	}
	return result, nil
}
