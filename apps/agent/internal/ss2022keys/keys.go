// Package ss2022keys validates fixed-length keys; the caller selects AES identity headers or ChaCha per-member ports.
package ss2022keys

import "encoding/base64"

func Size(cipher string) int {
	switch cipher {
	case "2022-blake3-aes-128-gcm":
		return 16
	case "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305":
		return 32
	default:
		return 0
	}
}

func Valid(cipher, key string) bool {
	size := Size(cipher)
	raw, err := base64.StdEncoding.Strict().DecodeString(key)
	return size > 0 && err == nil && len(raw) == size && base64.StdEncoding.EncodeToString(raw) == key
}
