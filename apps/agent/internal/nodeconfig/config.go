package nodeconfig

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/netip"
	"palsproxy/agent/internal/anytlspadding"
	"palsproxy/agent/internal/echconfig"
	"palsproxy/agent/internal/mierupattern"
	"palsproxy/agent/internal/multiplexconfig"
	"palsproxy/agent/internal/probeidentity"
	"palsproxy/agent/internal/realityconfig"
	"palsproxy/agent/internal/ss2022keys"
	"palsproxy/agent/internal/transportconfig"
	"palsproxy/agent/internal/vlessencryption"
	"palsproxy/agent/internal/xhttpconfig"
	"regexp"
	"strings"
	"time"
)

const MaxBytes = 16 * 1024 * 1024
const maxRevision = 9007199254740991

var uuid = regexp.MustCompile(`^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[1-8][a-fA-F0-9]{3}-[89abAB][a-fA-F0-9]{3}-[a-fA-F0-9]{12}$`)
var alias = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
var password = regexp.MustCompile(`^[a-f0-9]{64}$`)
var hostname = regexp.MustCompile(`^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$`)

type Snapshot struct {
	MeterRevision   uint64  `json:"meter_revision,omitempty"`
	MeterBoundaries []int64 `json:"meter_boundaries,omitempty"`
	MachineID       string  `json:"machine_id"`
	Revision        uint64  `json:"revision"`
	Nodes           []Node  `json:"nodes"`
}

// IssuedCertificateBinding is a control-plane selection, never a file path.
type IssuedCertificateBinding struct {
	RequestID   string `json:"request_id"`
	CSRHash     string `json:"csr_sha256"`
	Fingerprint string `json:"fingerprint_sha256"`
}
type Node struct {
	AccessOwners      map[string][]string       `json:"access_owners,omitempty"`
	ECHServerKeys     string                    `json:"ech_server_keys,omitempty"`
	ECHConfigList     string                    `json:"ech_config_list,omitempty"`
	VlessEncryption   string                    `json:"vless_encryption,omitempty"`
	VlessDecryption   string                    `json:"vless_decryption,omitempty"`
	RealityPublicKey  string                    `json:"reality_public_key,omitempty"`
	RealityPrivateKey string                    `json:"reality_private_key,omitempty"`
	Probe             *probeidentity.Profile    `json:"probe,omitempty"`
	ObfsPassword      string                    `json:"obfs_password,omitempty"`
	ServerKey         string                    `json:"server_key,omitempty"`
	IssuedCertificate *IssuedCertificateBinding `json:"issued_certificate,omitempty"`
	ID                string                    `json:"node_id"`
	MachineID         string                    `json:"machine_id"`
	Revision          uint64                    `json:"revision"`
	Settings          Settings                  `json:"settings"`
	Members           []Member                  `json:"members"`
}

var proxyUsername = regexp.MustCompile(`^[a-zA-Z0-9_-]{16,80}$`)

type Settings struct {
	Multiplex             *multiplexconfig.Options `json:"multiplex,omitempty"`
	ECH                   *echconfig.Options       `json:"ech,omitempty"`
	XHTTPExtra            xhttpconfig.Extra        `json:"xhttp_extra,omitempty"`
	Encryption            *vlessencryption.Options `json:"encryption,omitempty"`
	TrafficPattern        string                   `json:"traffic_pattern,omitempty"`
	H2Path                string                   `json:"h2_path,omitempty"`
	H2Hosts               []string                 `json:"h2_hosts,omitempty"`
	H2Host                string                   `json:"h2_host,omitempty"`
	XHTTPPath             string                   `json:"xhttp_path,omitempty"`
	XHTTPHost             string                   `json:"xhttp_host,omitempty"`
	XHTTPMode             string                   `json:"xhttp_mode,omitempty"`
	HTTPUpgradePath       string                   `json:"httpupgrade_path,omitempty"`
	HTTPUpgradeHost       string                   `json:"httpupgrade_host,omitempty"`
	GRPCServiceName       string                   `json:"grpc_service_name,omitempty"`
	ListenPortEnd         uint16                   `json:"listen_port_end,omitempty"`
	ServerPortEnd         uint16                   `json:"server_port_end,omitempty"`
	UDPOverTCP            bool                     `json:"udp_over_tcp,omitempty"`
	QUIC                  bool                     `json:"quic,omitempty"`
	Transport             string                   `json:"transport,omitempty"`
	Security              string                   `json:"security,omitempty"`
	RealityTarget         string                   `json:"reality_target,omitempty"`
	RealityShortID        string                   `json:"reality_short_id,omitempty"`
	SendBPS               uint64                   `json:"send_bps,omitempty"`
	ReceiveBPS            uint64                   `json:"receive_bps,omitempty"`
	IgnoreClientBandwidth bool                     `json:"ignore_client_bandwidth,omitempty"`
	ObfsEnabled           bool                     `json:"obfs_enabled,omitempty"`
	SalamanderPassword    string                   `json:"salamander_password,omitempty"`
	ALPN                  []string                 `json:"alpn,omitempty"`
	UDPRelayMode          string                   `json:"udp_relay_mode,omitempty"`
	CongestionControl     string                   `json:"congestion_control,omitempty"`
	PaddingScheme         []string                 `json:"padding_scheme,omitempty"`
	TLSEnabled            *bool                    `json:"tls_enabled,omitempty"`
	Network               string                   `json:"network,omitempty"`
	WebSocketPath         string                   `json:"ws_path,omitempty"`
	WebSocketHost         string                   `json:"ws_host,omitempty"`
	Flow                  string                   `json:"flow,omitempty"`
	Cipher                string                   `json:"cipher,omitempty"`
	Protocol              string                   `json:"protocol"`
	Listen                string                   `json:"listen"`
	Port                  uint16                   `json:"port"`
	Server                string                   `json:"server"`
	ServerPort            uint16                   `json:"server_port"`
	ServerName            string                   `json:"server_name,omitempty"`
	CertificateRef        string                   `json:"certificate_ref,omitempty"`
}

func (s Settings) UsesProxyAccounts() bool {
	return s.Protocol == "http" || s.Protocol == "socks"
}

func (s Settings) UsesNamedAccounts() bool {
	return s.UsesProxyAccounts() || s.Protocol == "mieru" || s.Protocol == "naive"
}

func (s Settings) UsesTLS() bool {
	return (s.UsesProxyAccounts() && s.TLSEnabled != nil && *s.TLSEnabled) || (s.Protocol == "trojan" && s.Security != "reality") || (s.Protocol == "vmess" && s.Security != "none") || (s.Protocol == "vless" && s.Security != "reality" && s.Security != "none") || s.Protocol == "anytls" || s.Protocol == "naive" || s.UsesQUIC()
}

func (s Settings) UsesQUIC() bool {
	return s.Protocol == "hysteria" || s.Protocol == "hysteria2" || s.Protocol == "tuic"
}

type Member struct {
	PortOffset *uint16 `json:"port_offset,omitempty"`
	UUID       string  `json:"uuid,omitempty"`
	Username   string  `json:"username,omitempty"`
	ID         string  `json:"member_id"`
	Password   string  `json:"password"`
}

func host(value string) bool {
	if len(value) == 0 || len(value) > 253 {
		return false
	}
	if addr, err := netip.ParseAddr(value); err == nil {
		return addr.Zone() == ""
	}
	return hostname.MatchString(value)
}

// Parse rejects malformed or foreign configurations before any local file or
// listener is touched. Errors never echo credentials or raw response bodies.
func Parse(data []byte, expectedMachine string) (Snapshot, error) {
	fail := errors.New("invalid machine configuration")
	if len(data) > MaxBytes || !uuid.MatchString(expectedMachine) {
		return Snapshot{}, fail
	}
	if !uniqueKeys(json.NewDecoder(bytes.NewReader(data)), 0) {
		return Snapshot{}, fail
	}
	var snapshot Snapshot
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&snapshot) != nil || decoder.Decode(new(any)) != io.EOF {
		return Snapshot{}, fail
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, &fields) != nil || fields["revision"] == nil || string(fields["revision"]) == "null" {
		return Snapshot{}, fail
	}
	if snapshot.MachineID != expectedMachine || snapshot.Revision > maxRevision || snapshot.Nodes == nil || len(snapshot.Nodes) > 100 {
		return Snapshot{}, fail
	}
	if snapshot.MeterRevision > snapshot.Revision || len(snapshot.MeterBoundaries) > 1024 {
		return Snapshot{}, fail
	}
	for i, at := range snapshot.MeterBoundaries {
		if at <= 0 || at > 253402300799 || (i > 0 && snapshot.MeterBoundaries[i-1] >= at) {
			return Snapshot{}, fail
		}
	}
	var wireNodes []map[string]json.RawMessage
	if json.Unmarshal(fields["nodes"], &wireNodes) != nil {
		return Snapshot{}, fail
	}
	for _, raw := range wireNodes {
		if value, ok := raw["probe"]; ok && bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return Snapshot{}, fail
		}
		if binding, ok := raw["issued_certificate"]; ok && bytes.Equal(bytes.TrimSpace(binding), []byte("null")) {
			return Snapshot{}, fail
		}
	}
	seen := map[string]bool{}
	for index, node := range snapshot.Nodes {
		if !uuid.MatchString(node.ID) || seen[node.ID] || node.MachineID != expectedMachine || node.Revision == 0 || node.Revision > snapshot.Revision || node.Members == nil || len(node.Members) > 1000 {
			return Snapshot{}, fail
		}
		seen[node.ID] = true
		if b := node.IssuedCertificate; b != nil {
			if !uuid.MatchString(b.RequestID) || !password.MatchString(b.CSRHash) || !password.MatchString(b.Fingerprint) {
				return Snapshot{}, fail
			}
		}
		s := node.Settings
		address, err := netip.ParseAddr(s.Listen)
		if err != nil || address.Zone() != "" || s.Port == 0 || s.ServerPort == 0 || !host(s.Server) {
			return Snapshot{}, fail
		}
		var settingsFields map[string]json.RawMessage
		if json.Unmarshal(wireNodes[index]["settings"], &settingsFields) != nil {
			return Snapshot{}, fail
		}
		for _, key := range []string{"listen_port_end", "server_port_end"} {
			if raw, exists := settingsFields[key]; exists && ((s.Protocol != "mieru" && !(s.Protocol == "shadowsocks" && s.Cipher == "2022-blake3-chacha20-poly1305")) || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) || bytes.Equal(bytes.TrimSpace(raw), []byte("0"))) {
				return Snapshot{}, fail
			}
		}
		if s.Protocol == "mieru" || (s.Protocol == "shadowsocks" && s.Cipher == "2022-blake3-chacha20-poly1305") {
			end, published := s.ListenPortEnd, s.ServerPortEnd
			if end == 0 {
				end = s.Port
			}
			if published == 0 {
				published = s.ServerPort
			}
			if end < s.Port || published < s.ServerPort || end-s.Port >= 64 || end-s.Port != published-s.ServerPort {
				return Snapshot{}, fail
			}
		}
		if raw, exists := settingsFields["traffic_pattern"]; exists {
			if s.Protocol != "mieru" || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
				return Snapshot{}, fail
			}
			if _, err := mierupattern.Parse(s.TrafficPattern); err != nil {
				return Snapshot{}, fail
			}
		}
		if s.Protocol != "mieru" && settingsFields["transport"] != nil {
			return Snapshot{}, fail
		}
		if value, exists := settingsFields["quic"]; exists && (s.Protocol != "naive" || bytes.Equal(bytes.TrimSpace(value), []byte("null"))) {
			return Snapshot{}, fail
		}
		if value, exists := settingsFields["udp_over_tcp"]; exists && (s.Protocol != "naive" || bytes.Equal(bytes.TrimSpace(value), []byte("null"))) {
			return Snapshot{}, fail
		}
		if !validQUICSettings(s, settingsFields) {
			return Snapshot{}, fail
		}
		if !s.UsesProxyAccounts() && settingsFields["tls_enabled"] != nil {
			return Snapshot{}, fail
		}
		if s.UsesProxyAccounts() && (s.TLSEnabled == nil || settingsFields["network"] != nil || settingsFields["ws_path"] != nil || settingsFields["ws_host"] != nil) {
			return Snapshot{}, fail
		}
		if s.Protocol == "naive" && (settingsFields["network"] != nil || settingsFields["ws_path"] != nil || settingsFields["ws_host"] != nil) {
			return Snapshot{}, fail
		}
		if s.Protocol == "anytls" {
			if settingsFields["network"] != nil || settingsFields["ws_path"] != nil || settingsFields["ws_host"] != nil || len(s.PaddingScheme) > 128 || !anytlspadding.Valid(strings.Join(s.PaddingScheme, "\n")) {
				return Snapshot{}, fail
			}
			for _, line := range s.PaddingScheme {
				if len(line) == 0 || len(line) > 512 || strings.ContainsAny(line, "\r\n\x00") {
					return Snapshot{}, fail
				}
			}
		} else if settingsFields["padding_scheme"] != nil {
			return Snapshot{}, fail
		}
		if raw, exists := settingsFields["grpc_service_name"]; exists && (s.Network != "grpc" || s.GRPCServiceName == "" || bytes.Equal(bytes.TrimSpace(raw), []byte("null"))) {
			return Snapshot{}, fail
		}
		for _, field := range []string{"httpupgrade_path", "httpupgrade_host"} {
			if raw, exists := settingsFields[field]; exists && (s.Network != "httpupgrade" || bytes.Equal(bytes.TrimSpace(raw), []byte("null"))) {
				return Snapshot{}, fail
			}
		}
		for _, field := range []string{"xhttp_path", "xhttp_host", "xhttp_mode", "xhttp_extra"} {
			if raw, exists := settingsFields[field]; exists && (s.Network != "xhttp" || bytes.Equal(bytes.TrimSpace(raw), []byte("null"))) {
				return Snapshot{}, fail
			}
		}
		for _, field := range []string{"h2_path", "h2_host", "h2_hosts"} {
			if raw, exists := settingsFields[field]; exists && (s.Network != "h2" || bytes.Equal(bytes.TrimSpace(raw), []byte("null"))) {
				return Snapshot{}, fail
			}
		}
		if (s.Network == "grpc" || s.Network == "httpupgrade" || s.Network == "xhttp" || s.Network == "h2") && (s.Protocol != "trojan" && s.Protocol != "vmess" && s.Protocol != "vless") {
			return Snapshot{}, fail
		}
		if settingsFields["h2_hosts"] != nil && settingsFields["h2_host"] != nil {
			return Snapshot{}, fail
		}
		if s.UsesTLS() || s.Protocol == "vmess" || s.Protocol == "vless" || s.Protocol == "trojan" {
			transport, err := transportconfig.NormalizeSettings(transportconfig.Settings{Network: s.Network, XHTTPExtra: s.XHTTPExtra, H2Hosts: s.H2Hosts, H2Path: s.H2Path, H2Host: s.H2Host, WebSocketPath: s.WebSocketPath, WebSocketHost: s.WebSocketHost, GRPCServiceName: s.GRPCServiceName, HTTPUpgradePath: s.HTTPUpgradePath, HTTPUpgradeHost: s.HTTPUpgradeHost, XHTTPPath: s.XHTTPPath, XHTTPHost: s.XHTTPHost, XHTTPMode: s.XHTTPMode})
			if err != nil {
				return Snapshot{}, fail
			}
			for _, field := range []string{"network", "ws_path", "ws_host"} {
				if raw, ok := settingsFields[field]; ok && bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
					return Snapshot{}, fail
				}
			}
			if transport.Network != "ws" && (settingsFields["ws_path"] != nil || settingsFields["ws_host"] != nil) {
				return Snapshot{}, fail
			}
			if s.Protocol == "vless" && s.Flow != "" && (transport.Network != "tcp" || s.Security == "none") {
				return Snapshot{}, fail
			}
		} else if settingsFields["network"] != nil || settingsFields["ws_path"] != nil || settingsFields["ws_host"] != nil {
			return Snapshot{}, fail
		}
		if s.Protocol == "vless" {
			if s.Flow != "" && s.Flow != "xtls-rprx-vision" {
				return Snapshot{}, fail
			}
			if raw, ok := settingsFields["flow"]; ok && bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
				return Snapshot{}, fail
			}
		} else if settingsFields["flow"] != nil {
			return Snapshot{}, fail
		}

		if raw := settingsFields["multiplex"]; raw != nil {
			if s.Multiplex == nil || (s.Protocol != "trojan" && s.Protocol != "vmess" && s.Protocol != "vless") || s.Multiplex.Validate() != nil {
				return Snapshot{}, fail
			}
			var fields map[string]json.RawMessage
			if json.Unmarshal(raw, &fields) != nil {
				return Snapshot{}, fail
			}
			for key, value := range fields {
				if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
					return Snapshot{}, fail
				}
				if key == "brutal" {
					var rates map[string]json.RawMessage
					if json.Unmarshal(value, &rates) != nil {
						return Snapshot{}, fail
					}
					for _, rate := range rates {
						if bytes.Equal(bytes.TrimSpace(rate), []byte("null")) {
							return Snapshot{}, fail
						}
					}
				}
			}
		}
		if s.ECH != nil {
			if (s.Protocol != "trojan" && s.Protocol != "vmess" && s.Protocol != "vless") || s.Security == "none" || s.Security == "reality" || echconfig.ValidatePair(s.ECH, node.ECHServerKeys, node.ECHConfigList) != nil {
				return Snapshot{}, fail
			}
		} else if settingsFields["ech"] != nil || wireNodes[index]["ech_server_keys"] != nil || wireNodes[index]["ech_config_list"] != nil {
			return Snapshot{}, fail
		}
		if settingsFields["encryption"] != nil && (s.Protocol != "vless" || s.Encryption == nil) {
			return Snapshot{}, fail
		}
		if s.Encryption != nil {
			if s.Protocol != "vless" || s.Encryption.ValidatePair(node.VlessDecryption, node.VlessEncryption) != nil {
				return Snapshot{}, fail
			}
		} else if wireNodes[index]["vless_encryption"] != nil || wireNodes[index]["vless_decryption"] != nil {
			return Snapshot{}, fail
		}
		if s.Security == "reality" {
			if raw, ok := settingsFields["reality_short_id"]; ok && bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
				return Snapshot{}, fail
			}
			reality := realityconfig.Settings{Target: s.RealityTarget, PrivateKey: node.RealityPrivateKey, ShortID: s.RealityShortID}
			if (s.Protocol != "vless" && s.Protocol != "trojan") || reality.Validate(s.ServerName) != nil || (s.Network != "" && s.Network != "tcp") || settingsFields["certificate_ref"] != nil || node.IssuedCertificate != nil {
				return Snapshot{}, fail
			}
			if wireNodes[index]["reality_public_key"] != nil {
				public, err := reality.PublicKey()
				if err != nil || public != node.RealityPublicKey {
					return Snapshot{}, fail
				}
			}
		} else {
			if wireNodes[index]["reality_public_key"] != nil || settingsFields["reality_target"] != nil || settingsFields["reality_short_id"] != nil || wireNodes[index]["reality_private_key"] != nil {
				return Snapshot{}, fail
			}
			if settingsFields["security"] != nil && ((s.Protocol != "vless" && s.Protocol != "vmess" && s.Protocol != "trojan") || (s.Security != "tls" && !(s.Security == "none" && (s.Protocol == "vmess" || s.Protocol == "vless")))) {
				return Snapshot{}, fail
			}
		}
		if s.ObfsEnabled {
			if (s.Protocol != "hysteria" && s.Protocol != "hysteria2") || !password.MatchString(node.ObfsPassword) || s.SalamanderPassword != "" {
				return Snapshot{}, fail
			}
		} else if wireNodes[index]["obfs_password"] != nil {
			return Snapshot{}, fail
		}
		if node.Probe != nil && (s.Protocol != "socks" || node.Probe.Validate(time.Now()) != nil) {
			return Snapshot{}, fail
		}
		switch s.Protocol {
		case "trojan", "vmess", "vless", "anytls", "naive", "hysteria", "hysteria2", "tuic":
			if (s.Security != "none" && (!host(s.ServerName) || (s.Security != "reality" && !alias.MatchString(s.CertificateRef)))) || (s.Security == "none" && (settingsFields["server_name"] != nil || settingsFields["certificate_ref"] != nil || node.IssuedCertificate != nil)) || settingsFields["cipher"] != nil {
				return Snapshot{}, fail
			}
		case "http", "socks":
			if s.Protocol == "socks" && s.UsesTLS() && !strings.EqualFold(s.Server, s.ServerName) {
				return Snapshot{}, fail
			}
			if settingsFields["cipher"] != nil {
				return Snapshot{}, fail
			}
			if s.UsesTLS() {
				if !host(s.ServerName) || !alias.MatchString(s.CertificateRef) {
					return Snapshot{}, fail
				}
			} else if settingsFields["server_name"] != nil || settingsFields["certificate_ref"] != nil || node.IssuedCertificate != nil {
				return Snapshot{}, fail
			}
		case "mieru":
			if (s.Transport != "tcp" && s.Transport != "udp") || settingsFields["server_name"] != nil || settingsFields["certificate_ref"] != nil || settingsFields["cipher"] != nil || node.IssuedCertificate != nil {
				return Snapshot{}, fail
			}
		case "shadowsocks":
			if settingsFields["server_name"] != nil || settingsFields["certificate_ref"] != nil || node.IssuedCertificate != nil {
				return Snapshot{}, fail
			}
			switch s.Cipher {
			case "aes-128-gcm", "aes-256-gcm", "chacha20-ietf-poly1305", "2022-blake3-aes-128-gcm", "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305":
			default:
				return Snapshot{}, fail
			}
		default:
			return Snapshot{}, fail
		}
		uses2022 := s.Protocol == "shadowsocks" && ss2022keys.Size(s.Cipher) > 0
		if uses2022 && s.Cipher != "2022-blake3-chacha20-poly1305" {
			if !ss2022keys.Valid(s.Cipher, node.ServerKey) {
				return Snapshot{}, fail
			}
		} else if wireNodes[index]["server_key"] != nil {
			return Snapshot{}, fail
		}
		identities := map[string]bool{}
		usernames := map[string]bool{}
		members, passwords := map[string]bool{}, map[string]bool{}
		if node.AccessOwners != nil {
			if len(node.AccessOwners) > 1000 {
				return Snapshot{}, fail
			}
			assigned := make(map[string]bool)
			for owner, ids := range node.AccessOwners {
				if !uuid.MatchString(owner) || ids == nil {
					return Snapshot{}, fail
				}
				for _, id := range ids {
					if assigned[id] || id == owner {
						return Snapshot{}, fail
					}
					assigned[id] = true
				}
			}
			if len(assigned) != len(node.Members) {
				return Snapshot{}, fail
			}
			for _, m := range node.Members {
				if !assigned[m.ID] {
					return Snapshot{}, fail
				}
			}
		}
		var wireMembers []map[string]json.RawMessage
		if json.Unmarshal(wireNodes[index]["members"], &wireMembers) != nil {
			return Snapshot{}, fail
		}
		offsets := map[uint16]bool{}
		for memberIndex, member := range node.Members {
			if s.Protocol == "shadowsocks" && s.Cipher == "2022-blake3-chacha20-poly1305" {
				end := s.ListenPortEnd
				if end == 0 {
					end = s.Port
				}
				if member.PortOffset == nil || *member.PortOffset > end-s.Port || offsets[*member.PortOffset] {
					return Snapshot{}, fail
				}
				offsets[*member.PortOffset] = true
			} else if member.PortOffset != nil || wireMembers[memberIndex]["port_offset"] != nil {
				return Snapshot{}, fail
			}
			if node.Probe != nil && (member.ID == node.Probe.ID || member.Username == node.Probe.Username || member.Password == node.Probe.Password) {
				return Snapshot{}, fail
			}
			if s.Protocol == "tuic" {
				if !uuid.MatchString(member.UUID) || member.UUID != strings.ToLower(member.UUID) || member.UUID == member.ID || identities[member.UUID] {
					return Snapshot{}, fail
				}
				identities[member.UUID] = true
			} else if member.UUID != "" {
				return Snapshot{}, fail
			}
			if s.UsesNamedAccounts() {
				if !proxyUsername.MatchString(member.Username) || member.Username == member.ID || usernames[member.Username] {
					return Snapshot{}, fail
				}
				usernames[member.Username] = true
			} else if member.Username != "" {
				return Snapshot{}, fail
			}
			validCredential := password.MatchString(member.Password)
			if uses2022 {
				validCredential = ss2022keys.Valid(s.Cipher, member.Password) && member.Password != node.ServerKey
			}
			if s.Protocol == "vmess" || s.Protocol == "vless" {
				validCredential = uuid.MatchString(member.Password) && member.Password == strings.ToLower(member.Password)
			}
			if !uuid.MatchString(member.ID) || !validCredential || members[member.ID] || passwords[member.Password] {
				return Snapshot{}, fail
			}
			members[member.ID], passwords[member.Password] = true, true
		}
	}
	return snapshot, nil
}

func uniqueKeys(decoder *json.Decoder, depth int) bool {
	if depth > 12 {
		return false
	}
	token, err := decoder.Token()
	if err != nil {
		return false
	}
	delimiter, ok := token.(json.Delim)
	if !ok {
		return true
	}
	switch delimiter {
	case '{':
		seen := map[string]bool{}
		for decoder.More() {
			key, err := decoder.Token()
			if err != nil {
				return false
			}
			name, ok := key.(string)
			if !ok || seen[name] {
				return false
			}
			seen[name] = true
			if !uniqueKeys(decoder, depth+1) {
				return false
			}
		}
	case '[':
		for decoder.More() {
			if !uniqueKeys(decoder, depth+1) {
				return false
			}
		}
	default:
		return false
	}
	_, err = decoder.Token()
	return err == nil
}
