package core

import (
	"encoding/base64"
	"errors"
	"strconv"
)

// ChaCha has no AES identity header. Assign independent standard single-user
// inbounds within one managed range, using the existing Xray core and counters.
type Shadowsocks2022PortMember struct {
	Member
	Port uint16
}
type Shadowsocks2022ChaCha struct {
	Listen  string
	Port    uint16
	PortEnd uint16
	Members []Shadowsocks2022PortMember
}

func StartShadowsocks2022ChaCha(input Shadowsocks2022ChaCha) (*Instance, error) {
	end := input.PortEnd
	if end == 0 {
		end = input.Port
	}
	if end < input.Port || int(end)-int(input.Port) >= 64 || len(input.Members) == 0 || len(input.Members) > int(end)-int(input.Port)+1 {
		return nil, errors.New("invalid Shadowsocks ChaCha member range")
	}
	members := make([]Member, len(input.Members))
	for i, member := range input.Members {
		members[i] = member.Member
	}
	if _, err := memberClientsMatching(input.Listen, input.Port, members, func(key string) bool {
		raw, err := base64.StdEncoding.Strict().DecodeString(key)
		return err == nil && len(raw) == 32 && base64.StdEncoding.EncodeToString(raw) == key
	}); err != nil {
		return nil, err
	}
	ports := map[uint16]bool{}
	inbounds := make([]any, 0, len(input.Members))
	for _, member := range input.Members {
		if member.Port < input.Port || member.Port > end || ports[member.Port] {
			return nil, errors.New("invalid or duplicate Shadowsocks member port")
		}
		ports[member.Port] = true
		inbounds = append(inbounds, map[string]any{
			"tag": "managed-ss2022-member-" + strconv.Itoa(int(member.Port)), "listen": input.Listen, "port": member.Port, "protocol": "shadowsocks",
			"settings":       map[string]any{"method": "2022-blake3-chacha20-poly1305", "password": member.Password, "email": member.ID, "network": "tcp,udp"},
			"streamSettings": map[string]any{"network": "tcp", "security": "none"},
		})
	}
	return startConfiguredCore(managedCoreConfig(inbounds))
}

func (r *Runtime) ApplyShadowsocks2022ChaCha(revision uint64, input Shadowsocks2022ChaCha) error {
	members := make([]Member, len(input.Members))
	for i, member := range input.Members {
		members[i] = member.Member
	}
	return r.apply(revision, members, nil, func() (*Instance, error) { return StartShadowsocks2022ChaCha(input) })
}
