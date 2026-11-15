package core

import (
	"errors"
	_ "github.com/xtls/xray-core/proxy/vless/inbound"
	_ "github.com/xtls/xray-core/proxy/vless/outbound"
	"palsproxy/agent/internal/vlessencryption"
)

// VLESS shares per-member UUID credentials across TLS, Reality and explicit no TLS.
type VLESS struct {
	TLSNode
	Flow       string
	Decryption string
}

func StartVLESS(input VLESS) (*Instance, error) {
	if input.Flow != "" && input.Flow != "xtls-rprx-vision" {
		return nil, errors.New("unsupported VLESS flow")
	}
	if input.DisableTLS && (input.Flow != "" || input.Reality != nil) {
		return nil, errors.New("VLESS plaintext cannot use Vision or Reality")
	}
	if input.Flow != "" && input.Network != "" && input.Network != "tcp" {
		return nil, errors.New("VLESS Vision requires TCP transport")
	}
	clients, err := uuidMemberClients(input.TLSNode)
	if err != nil {
		return nil, err
	}
	for _, client := range clients {
		client["flow"] = input.Flow
	}
	decryption := input.Decryption
	if decryption == "" {
		decryption = "none"
	}
	if decryption != "none" {
		if _, err := vlessencryption.ParseServer(decryption); err != nil {
			return nil, vlessencryption.ErrInvalid
		}
	}
	settings := map[string]any{"clients": clients, "decryption": decryption}
	return startTLSNodeSettings(input.TLSNode, "vless", settings)
}
