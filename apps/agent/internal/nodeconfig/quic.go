package nodeconfig

import "encoding/json"

// ValidTUICALPN accepts visible ASCII protocol IDs, matching the public contract.
func ValidTUICALPN(protocols []string) bool {
	if len(protocols) > 16 {
		return false
	}
	seen := map[string]bool{}
	for _, protocol := range protocols {
		if len(protocol) == 0 || len(protocol) > 255 || seen[protocol] {
			return false
		}
		seen[protocol] = true
		for _, b := range []byte(protocol) {
			if b < 0x21 || b > 0x7e {
				return false
			}
		}
	}
	return true
}

// Validate protocol-specific fields before certificates or listeners are touched.
func validQUICSettings(s Settings, fields map[string]json.RawMessage) bool {
	for _, field := range []string{"ignore_client_bandwidth", "salamander_password"} {
		if raw, present := fields[field]; present && (s.Protocol != "hysteria2" || string(raw) == "null") {
			return false
		}
	}
	for _, field := range []string{"send_bps", "receive_bps", "obfs_enabled"} {
		if raw, present := fields[field]; present && ((s.Protocol != "hysteria" && s.Protocol != "hysteria2") || string(raw) == "null") {
			return false
		}
	}
	if s.Protocol == "hysteria" && (s.SendBPS < 16384 || s.ReceiveBPS < 16384 || s.SendBPS > 125000000000 || s.ReceiveBPS > 125000000000) {
		return false
	}
	for _, field := range []string{"congestion_control", "alpn", "udp_relay_mode"} {
		if raw, present := fields[field]; present && (s.Protocol != "tuic" || string(raw) == "null") {
			return false
		}
	}
	if s.UDPRelayMode != "" && s.UDPRelayMode != "native" && s.UDPRelayMode != "quic" {
		return false
	}
	if !ValidTUICALPN(s.ALPN) {
		return false
	}
	if s.SendBPS > 1<<50 || s.ReceiveBPS > 1<<50 || len(s.SalamanderPassword) > 512 {
		return false
	}
	if s.Protocol == "tuic" && s.CongestionControl != "" && s.CongestionControl != "cubic" && s.CongestionControl != "new_reno" && s.CongestionControl != "bbr" {
		return false
	}
	return !s.UsesQUIC() || (fields["network"] == nil && fields["ws_path"] == nil && fields["ws_host"] == nil)
}
