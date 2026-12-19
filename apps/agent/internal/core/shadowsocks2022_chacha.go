package core

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	xray "github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/features/inbound"
	"github.com/xtls/xray-core/infra/conf/serial"
	"palsproxy/agent/internal/nodeconfig"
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
		inbounds = append(inbounds, portInbound(input.Listen, member))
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

func portInbound(listen string, member Shadowsocks2022PortMember) map[string]any {
	return map[string]any{
		"tag": "managed-ss2022-member-" + rand.Text(), "listen": listen, "port": member.Port, "protocol": "shadowsocks",
		"settings":       map[string]any{"method": "2022-blake3-chacha20-poly1305", "password": member.Password, "email": member.ID, "network": "tcp,udp"},
		"streamSettings": map[string]any{"network": "tcp", "security": "none"},
	}
}

// Each ChaCha account has an independent inbound. Replace just its port,
// keeping the other authenticated streams and the shared stats manager live.
func attachPortAccess(ctx context.Context, instance *Instance, configs []any) error {
	manager, ok := instance.GetFeature(inbound.ManagerType()).(inbound.Manager)
	if !ok {
		return errors.New("inbound manager unavailable")
	}
	registry := &accountProxyServer{ctx: ctx, accounts: map[string]*memberProxyCounter{}}
	ports := map[string]uint16{}
	tags := map[string]string{}
	var listen string
	var base uint16
	for _, v := range configs {
		c := v.(map[string]any)
		id := c["settings"].(map[string]any)["email"].(string)
		ports[id] = c["port"].(uint16)
		listen = c["listen"].(string)
		tags[id] = c["tag"].(string)
		registry.accounts[id] = &memberProxyCounter{id: id, xrayTag: tags[id]}
	}
	if err := registerAccessGate(ctx, instance, registry); err != nil {
		return err
	}
	instance.changeUsers = func(old, next []nodeconfig.Member, cut func() error) error {
		for _, member := range old {
			port, exists := ports[member.ID]
			if !exists || member.PortOffset == nil || port <= *member.PortOffset {
				return errors.New("invalid port access")
			}
			base = port - *member.PortOffset
			break
		}
		return registry.updateAccess(old, next, cut, func(removed, added []nodeconfig.Member) error {
			for _, m := range removed {
				if err := manager.RemoveHandler(ctx, tags[m.ID]); err != nil {
					return errors.New("cannot remove port access")
				}
				delete(ports, m.ID)
				delete(tags, m.ID)
			}
			for _, m := range added {
				if m.PortOffset == nil || base == 0 {
					return errors.New("missing port assignment")
				}
				cfg := portInbound(listen, Shadowsocks2022PortMember{Member: Member{ID: m.ID, Password: m.Password}, Port: base + *m.PortOffset})
				data, err := json.Marshal(managedCoreConfig([]any{cfg}))
				if err != nil {
					return err
				}
				parsed, err := serial.LoadJSONConfig(bytes.NewReader(data))
				if err != nil || len(parsed.Inbound) != 1 || xray.AddInboundHandler(instance.Instance, parsed.Inbound[0]) != nil {
					return errors.New("cannot install port access")
				}
				ports[m.ID] = base + *m.PortOffset
				tags[m.ID] = cfg["tag"].(string)
				registry.accounts[m.ID].xrayTag = tags[m.ID]
			}
			return nil
		})
	}
	return nil
}
