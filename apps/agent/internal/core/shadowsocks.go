package core

import (
	"errors"
	_ "github.com/xtls/xray-core/proxy/shadowsocks"
)

// Shadowsocks uses independent member credentials; it never takes an upstream
// shared-account password or arbitrary Xray settings from the panel.
type Shadowsocks struct {
	Listen  string
	Port    uint16
	Cipher  string
	Members []Member
}

func StartShadowsocks(input Shadowsocks) (*Instance, error) {
	switch input.Cipher {
	case "aes-128-gcm", "aes-256-gcm", "chacha20-ietf-poly1305":
	default:
		return nil, errors.New("unsupported Shadowsocks cipher")
	}
	clients, err := memberClients(input.Listen, input.Port, input.Members)
	if err != nil {
		return nil, err
	}
	for _, client := range clients {
		client["method"] = input.Cipher
	}
	return startConfiguredCore(map[string]any{
		"log":       map[string]any{"loglevel": "none", "access": "none", "error": "none"},
		"stats":     map[string]any{},
		"policy":    map[string]any{"levels": map[string]any{"0": map[string]any{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}}},
		"inbounds":  []any{map[string]any{"tag": "managed-shadowsocks", "listen": input.Listen, "port": input.Port, "protocol": "shadowsocks", "settings": map[string]any{"clients": clients, "network": "tcp,udp"}}},
		"outbounds": []any{map[string]any{"protocol": "freedom", "tag": "direct"}},
	})
}
