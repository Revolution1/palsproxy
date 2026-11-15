// Package anytlspadding bounds operator-supplied padding before the protocol
// library allocates frames. An empty scheme selects the library default.
package anytlspadding

import (
	"strconv"
	"strings"
)

func Valid(scheme string) bool {
	if scheme == "" {
		return true
	}
	if len(scheme) > 16384 {
		return false
	}
	lines := strings.Split(scheme, "\n")
	if len(lines) > 128 {
		return false
	}
	seen := map[string]bool{}
	for _, line := range lines {
		if len(line) == 0 || len(line) > 512 || strings.ContainsAny(line, "\r\x00") {
			return false
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok || seen[key] {
			return false
		}
		seen[key] = true
		if key == "stop" {
			if !number(value, 0, 128) {
				return false
			}
			continue
		}
		if !number(key, 0, 127) {
			return false
		}
		total := 0
		for _, part := range strings.Split(value, ",") {
			if part == "c" {
				continue
			}
			lower, upper, ok := strings.Cut(part, "-")
			if !ok || !number(lower, 1, 65535) || !number(upper, 1, 65535) {
				return false
			}
			a, _ := strconv.Atoi(lower)
			b, _ := strconv.Atoi(upper)
			total += max(a, b)
			if total > 65535 {
				return false
			}
		}
	}
	return seen["stop"]
}
func number(value string, minimum, maximum int) bool {
	n, err := strconv.Atoi(value)
	return err == nil && strconv.Itoa(n) == value && n >= minimum && n <= maximum
}
