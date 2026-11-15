package fetcher

import (
	"net/url"
	"strings"
)

// Only explicitly stored upstream settings are accepted, never browser or
// service authentication headers. Keep limits aligned with the API contract.
type Headers map[string]string

func validateHeaders(headers Headers) error {
	for name, value := range headers {
		max := 0
		switch name {
		case "User-Agent":
			max = 256
		case "Accept":
			max = 512
		case "Authorization":
			max = 2048
		default:
			return failure("source_headers_invalid")
		}
		if len(value) == 0 || len(value) > max || strings.TrimSpace(value) == "" {
			return failure("source_headers_invalid")
		}
		for _, c := range []byte(value) {
			if c < 0x20 || c > 0x7e {
				return failure("source_headers_invalid")
			}
		}
	}
	return nil
}

func origin(u *url.URL) string {
	port := u.Port()
	if port == "" {
		port = "443"
	}
	return strings.ToLower(u.Scheme+"://"+u.Hostname()) + ":" + port
}
