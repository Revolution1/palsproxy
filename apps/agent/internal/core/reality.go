package core

import (
	"errors"
	_ "github.com/xtls/xray-core/transport/internet/reality"
	"palsproxy/agent/internal/realityconfig"
)

// Reality contains private server transport settings. Public subscriptions use
// the derived public key, never PrivateKey. Target is an operator-selected TLS endpoint.
type Reality = realityconfig.Settings

func realityStream(input TLSNode, settings Reality) (map[string]any, error) {
	if (input.Network != "" && input.Network != "tcp") || input.WebSocketPath != "" || input.WebSocketHost != "" || input.GRPCServiceName != "" || input.HTTPUpgradePath != "" || input.HTTPUpgradeHost != "" || input.XHTTPPath != "" || input.XHTTPHost != "" || input.XHTTPMode != "" || input.XHTTPExtra != nil || input.H2Path != "" || input.H2Host != "" || input.H2Hosts != nil {
		return nil, errors.New("Reality requires TCP transport")
	}
	if len(input.Certificate) != 0 || len(input.PrivateKey) != 0 || input.Roots != nil {
		return nil, errors.New("Reality cannot use a local TLS certificate")
	}
	if err := settings.Validate(input.ServerName); err != nil {
		return nil, err
	}
	return map[string]any{
		"network": "tcp", "security": "reality",
		"realitySettings": map[string]any{"target": settings.Target, "serverNames": []string{input.ServerName}, "privateKey": settings.PrivateKey, "shortIds": []string{settings.ShortID}, "show": false, "xver": 0},
	}, nil
}
