// Package realityconfig validates private Reality settings shared by admission and runtime.
package realityconfig

import (
	"crypto/ecdh"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net"
	"strconv"
	"strings"
)

type Settings struct {
	Target     string
	PrivateKey string
	ShortID    string
}

func (s Settings) Validate(serverName string) error {
	host, portText, err := net.SplitHostPort(s.Target)
	port, portErr := strconv.ParseUint(portText, 10, 16)
	if err != nil || portErr != nil || port == 0 || !validRealityHost(host) || !validRealityHost(serverName) {
		return errors.New("invalid Reality target or server name")
	}
	key, err := base64.RawURLEncoding.Strict().DecodeString(s.PrivateKey)
	if err != nil || len(key) != 32 || base64.RawURLEncoding.EncodeToString(key) != s.PrivateKey {
		return errors.New("invalid Reality private key")
	}
	shortID, err := hex.DecodeString(s.ShortID)
	if err != nil || len(shortID) > 8 || hex.EncodeToString(shortID) != s.ShortID {
		return errors.New("invalid Reality short ID")
	}
	return nil
}

func validRealityHost(host string) bool {
	if net.ParseIP(host) != nil {
		return true
	}
	if len(host) == 0 || len(host) > 253 {
		return false
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, character := range label {
			if !(character >= 'a' && character <= 'z' || character >= 'A' && character <= 'Z' || character >= '0' && character <= '9' || character == '-') {
				return false
			}
		}
	}
	return true
}

func (s Settings) PublicKey() (string, error) {
	raw, err := base64.RawURLEncoding.Strict().DecodeString(s.PrivateKey)
	if err != nil {
		return "", errors.New("invalid Reality private key")
	}
	key, err := ecdh.X25519().NewPrivateKey(raw)
	if err != nil {
		return "", errors.New("invalid Reality private key")
	}
	return base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()), nil
}
