// Package transportconfig validates the shared modeled TLS transports.
package transportconfig

import (
	"errors"
	"net/url"
	"palsproxy/agent/internal/xhttpconfig"
	"regexp"
	"strings"
)

type TLS struct {
	Extra                                  xhttpconfig.Extra
	Network, Path, Host, ServiceName, Mode string
	Hosts                                  []string
}

var grpcService = regexp.MustCompile("^[A-Za-z0-9_.-]{1,128}$")
var grpcPathSegment = regexp.MustCompile("^[A-Za-z0-9_.~-]{1,128}$")

func validGRPCService(value string) bool {
	if grpcService.MatchString(value) {
		return true
	}
	if len(value) > 2048 || !strings.HasPrefix(value, "/") {
		return false
	}
	parts := strings.Split(value[1:], "/")
	if len(parts) < 2 {
		return false
	}
	methods := strings.Split(parts[len(parts)-1], "|")
	if len(methods) > 2 || len(methods) == 2 && methods[0] == methods[1] {
		return false
	}
	for _, part := range append(parts[:len(parts)-1], methods...) {
		if !grpcPathSegment.MatchString(part) || part == "." || part == ".." {
			return false
		}
	}
	return true
}

// NormalizeWithService keeps protocol-specific fields from being silently ignored.
func NormalizeWithService(network, path, host, service string) (TLS, error) {
	if network != "grpc" {
		if service != "" {
			return TLS{}, errors.New("unexpected gRPC service name")
		}
		return Normalize(network, path, host)
	}
	if service == "" {
		service = "GunService"
	}
	if path != "" || host != "" || !validGRPCService(service) {
		return TLS{}, errors.New("invalid gRPC transport settings")
	}
	// Xray uses the same method for Tun/TunMulti when an absolute path has no
	// alias. Registering it twice makes the multi-message handler shadow Tun.
	// Keep the public single-message path and give the second handler a distinct name.
	if strings.HasPrefix(service, "/") && !strings.Contains(service, "|") {
		service += "|" + service[strings.LastIndex(service, "/")+1:] + "Multi"
	}
	return TLS{Network: "grpc", ServiceName: service}, nil
}

// Normalize returns the listener path, without client-only query parameters.
func Normalize(network, path, host string) (TLS, error) {
	fail := errors.New("invalid TLS transport settings")
	if network == "" {
		network = "tcp"
	}
	if network != "tcp" && network != "ws" {
		return TLS{}, fail
	}
	if network == "tcp" {
		if path != "" || host != "" {
			return TLS{}, fail
		}
		return TLS{Network: network}, nil
	}
	if path == "" {
		path = "/"
	}
	parsed, err := url.ParseRequestURI(path)
	if err != nil || !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.ContainsAny(path, "\r\n\t #") || len(path) > 2048 || parsed.IsAbs() || parsed.Query().Has("ed") {
		return TLS{}, fail
	}
	if host != "" {
		u, err := url.Parse("https://" + host)
		if err != nil || u.Host != host || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.Hostname() == "" || len(host) > 253 || strings.ContainsAny(host, "\r\n\t ") {
			return TLS{}, fail
		}
	}
	return TLS{Network: network, Path: parsed.Path, Host: host}, nil
}

// NormalizeTLS validates distinct fields without allowing one transport's settings
// to disappear when a caller selects another transport.
func NormalizeTLS(network, wsPath, wsHost, service, upgradePath, upgradeHost string) (TLS, error) {
	if network != "httpupgrade" {
		if upgradePath != "" || upgradeHost != "" {
			return TLS{}, errors.New("unexpected HTTPUpgrade settings")
		}
		return NormalizeWithService(network, wsPath, wsHost, service)
	}
	if wsPath != "" || wsHost != "" || service != "" {
		return TLS{}, errors.New("mixed HTTPUpgrade settings")
	}
	normalized, err := Normalize("ws", upgradePath, upgradeHost)
	if err != nil {
		return TLS{}, err
	}
	normalized.Network = "httpupgrade"
	return normalized, nil
}

// Settings keeps each transport's input fields distinct as the supported set grows.
type Settings struct {
	XHTTPExtra                                                                        xhttpconfig.Extra
	H2Hosts                                                                           []string
	Network, WebSocketPath, WebSocketHost, GRPCServiceName                            string
	HTTPUpgradePath, HTTPUpgradeHost, H2Path, H2Host, XHTTPPath, XHTTPHost, XHTTPMode string
}

func NormalizeSettings(s Settings) (TLS, error) {
	if s.Network == "h2" {
		if s.WebSocketPath != "" || s.WebSocketHost != "" || s.GRPCServiceName != "" || s.HTTPUpgradePath != "" || s.HTTPUpgradeHost != "" || s.XHTTPPath != "" || s.XHTTPHost != "" || s.XHTTPMode != "" || s.XHTTPExtra != nil {
			return TLS{}, errors.New("mixed H2 settings")
		}
		normalized, err := Normalize("ws", s.H2Path, s.H2Host)
		if err != nil {
			return TLS{}, err
		}
		if s.H2Hosts != nil {
			if s.H2Host != "" || len(s.H2Hosts) == 0 || len(s.H2Hosts) > 16 {
				return TLS{}, errors.New("invalid H2 hosts")
			}
			seen := map[string]bool{}
			for _, host := range s.H2Hosts {
				key := strings.ToLower(host)
				if host == "" || strings.Contains(host, ",") || seen[key] {
					return TLS{}, errors.New("invalid H2 hosts")
				}
				if _, err := Normalize("ws", "/", host); err != nil {
					return TLS{}, errors.New("invalid H2 hosts")
				}
				seen[key] = true
			}
			normalized.Hosts = append([]string(nil), s.H2Hosts...)
		} else if s.H2Host != "" {
			if strings.Contains(s.H2Host, ",") {
				return TLS{}, errors.New("invalid H2 host")
			}
			normalized.Hosts = []string{s.H2Host}
		}
		normalized.Network = "h2"
		return normalized, nil
	}
	if s.H2Path != "" || s.H2Host != "" || s.H2Hosts != nil {
		return TLS{}, errors.New("unexpected H2 settings")
	}
	if s.Network != "xhttp" {
		if s.XHTTPPath != "" || s.XHTTPHost != "" || s.XHTTPMode != "" || s.XHTTPExtra != nil {
			return TLS{}, errors.New("unexpected XHTTP settings")
		}
		return NormalizeTLS(s.Network, s.WebSocketPath, s.WebSocketHost, s.GRPCServiceName, s.HTTPUpgradePath, s.HTTPUpgradeHost)
	}
	if s.WebSocketPath != "" || s.WebSocketHost != "" || s.GRPCServiceName != "" || s.HTTPUpgradePath != "" || s.HTTPUpgradeHost != "" {
		return TLS{}, errors.New("mixed XHTTP settings")
	}
	mode := s.XHTTPMode
	if mode == "" {
		mode = "auto"
	}
	switch mode {
	case "auto", "stream-one", "stream-up", "packet-up":
	default:
		return TLS{}, errors.New("invalid XHTTP mode")
	}
	normalized, err := Normalize("ws", s.XHTTPPath, s.XHTTPHost)
	if err != nil {
		return TLS{}, err
	}
	extra, err := s.XHTTPExtra.ValidatedCopy(mode)
	if err != nil {
		return TLS{}, err
	}
	normalized.Extra = extra
	normalized.Network = "xhttp"
	normalized.Mode = mode
	return normalized, nil
}
