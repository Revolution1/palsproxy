package core

import (
	"errors"
	_ "github.com/xtls/xray-core/proxy/shadowsocks_2022"
	"palsproxy/agent/internal/ss2022keys"
)

// ServerKey stays in sealed node configuration. Each client receives its own
// server-key:member-key pair and cannot authenticate as another member.
type Shadowsocks2022 struct {
	Listen    string
	Port      uint16
	Cipher    string
	ServerKey string
	Members   []Member
}

func StartShadowsocks2022(input Shadowsocks2022) (*Instance, error) {
	if input.Cipher != "2022-blake3-aes-128-gcm" && input.Cipher != "2022-blake3-aes-256-gcm" {
		return nil, errors.New("unsupported Shadowsocks identity-header cipher")
	}
	validKey := func(key string) bool { return ss2022keys.Valid(input.Cipher, key) }
	if !validKey(input.ServerKey) || len(input.Members) == 0 {
		return nil, errors.New("invalid Shadowsocks 2022 server key or empty audience")
	}
	clients, err := memberClientsMatching(input.Listen, input.Port, input.Members, func(key string) bool { return key != input.ServerKey && validKey(key) })
	if err != nil {
		return nil, err
	}
	settings := map[string]any{"method": input.Cipher, "password": input.ServerKey, "clients": clients, "network": "tcp,udp"}
	return startNodeSettings(input.Listen, input.Port, "shadowsocks", settings, map[string]any{"network": "tcp", "security": "none"})
}
