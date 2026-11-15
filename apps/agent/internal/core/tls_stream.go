package core

import (
	_ "github.com/xtls/xray-core/transport/internet/grpc"
	_ "github.com/xtls/xray-core/transport/internet/http"
	_ "github.com/xtls/xray-core/transport/internet/httpupgrade"
	_ "github.com/xtls/xray-core/transport/internet/splithttp"
	_ "github.com/xtls/xray-core/transport/internet/websocket"
	"palsproxy/agent/internal/echconfig"
	"palsproxy/agent/internal/transportconfig"
	"strings"
)

// tlsStream shares admission rules with the private configuration parser.
func tlsStream(input TLSNode) (map[string]any, error) {
	transport, err := transportconfig.NormalizeSettings(transportconfig.Settings{Network: input.Network, XHTTPExtra: input.XHTTPExtra, H2Hosts: input.H2Hosts, H2Path: input.H2Path, H2Host: input.H2Host, WebSocketPath: input.WebSocketPath, WebSocketHost: input.WebSocketHost, GRPCServiceName: input.GRPCServiceName, HTTPUpgradePath: input.HTTPUpgradePath, HTTPUpgradeHost: input.HTTPUpgradeHost, XHTTPPath: input.XHTTPPath, XHTTPHost: input.XHTTPHost, XHTTPMode: input.XHTTPMode})
	if err != nil {
		return nil, err
	}
	stream := map[string]any{"network": transport.Network, "security": "tls", "tlsSettings": map[string]any{
		"minVersion": "1.2", "certificates": []any{map[string]any{"certificate": strings.Split(string(input.Certificate), "\n"), "key": strings.Split(string(input.PrivateKey), "\n")}},
	}}
	if input.ECHServerKeys != "" {
		if _, err := echconfig.PublicList(input.ECHServerKeys); err != nil {
			return nil, err
		}
		stream["tlsSettings"].(map[string]any)["echServerKeys"] = input.ECHServerKeys
	}
	if input.DisableTLS {
		delete(stream, "tlsSettings")
		stream["security"] = "none"
	}
	setALPN := func(protocol string) {
		if !input.DisableTLS {
			stream["tlsSettings"].(map[string]any)["alpn"] = []string{protocol}
		}
	}
	if transport.Network == "ws" {
		stream["wsSettings"] = map[string]any{"path": transport.Path, "host": transport.Host}
	}
	if transport.Network == "grpc" {
		stream["grpcSettings"] = map[string]any{"serviceName": transport.ServiceName}
		setALPN("h2")
	}
	if transport.Network == "httpupgrade" {
		stream["httpupgradeSettings"] = map[string]any{"path": transport.Path, "host": transport.Host}
		setALPN("http/1.1")
	}
	if transport.Network == "xhttp" {
		stream["xhttpSettings"] = map[string]any{"path": transport.Path, "host": transport.Host, "mode": transport.Mode}
		if transport.Extra != nil {
			stream["xhttpSettings"].(map[string]any)["extra"] = transport.Extra
		}
		setALPN("h2")
	}
	if transport.Network == "h2" {
		settings := map[string]any{"path": transport.Path}
		if len(transport.Hosts) > 0 {
			settings["host"] = transport.Hosts
		}
		stream["httpSettings"] = settings
		setALPN("h2")
	}
	return stream, nil
}
