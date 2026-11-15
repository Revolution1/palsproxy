// Package vlessencryption validates configuration only; Xray implements the protocol.
package vlessencryption

import (
	"bytes"
	"crypto/ecdh"
	"crypto/mlkem"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"
)

var ErrInvalid = errors.New("invalid VLESS encryption configuration")

const prefix = "mlkem768x25519plus"

type Config struct {
	Mode, Session, Padding string
	Keys                   [][]byte
	From, To               uint32
}
type Options struct {
	Authentications []string `json:"authentications"`
	Mode            string   `json:"mode"`
	RTT             string   `json:"rtt"`
	ReuseSeconds    uint32   `json:"reuse_seconds"`
	ReuseSecondsMax *uint32  `json:"reuse_seconds_max,omitempty"`
	ClientPadding   string   `json:"client_padding,omitempty"`
	ServerPadding   string   `json:"server_padding,omitempty"`
}

func number(s string, max uint64) (uint32, error) {
	if s == "" || len(s) > 1 && s[0] == '0' {
		return 0, ErrInvalid
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return 0, ErrInvalid
		}
	}
	n, err := strconv.ParseUint(s, 10, 32)
	if err != nil || n > max {
		return 0, ErrInvalid
	}
	return uint32(n), nil
}
func ValidPadding(value string) bool {
	if value == "" {
		return true
	}
	fields := strings.Split(value, ".")
	if len(fields) > 16 {
		return false
	}
	total := uint32(0)
	for i, field := range fields {
		if len(field) >= 20 {
			return false
		}
		parts := strings.Split(field, "-")
		if len(parts) != 3 {
			return false
		}
		probability, e := number(parts[0], 100)
		if e != nil {
			return false
		}
		limit := uint64(65553)
		if i%2 == 1 {
			limit = 60000
		}
		low, e := number(parts[1], limit)
		if e != nil {
			return false
		}
		high, e := number(parts[2], limit)
		if e != nil || low > high {
			return false
		}
		if i == 0 && (probability != 100 || low < 35) {
			return false
		}
		if i%2 == 0 {
			total += high
		}
	}
	return total <= 65553
}
func parse(value string, server bool) (Config, error) {
	limit := 16384
	if server {
		limit = 4096
	}
	if len(value) > limit {
		return Config{}, ErrInvalid
	}
	fields := strings.Split(value, ".")
	if len(fields) < 4 || len(fields) > 27 || fields[0] != prefix {
		return Config{}, ErrInvalid
	}
	c := Config{Mode: fields[1], Session: fields[2]}
	if c.Mode != "native" && c.Mode != "xorpub" && c.Mode != "random" {
		return Config{}, ErrInvalid
	}
	if server {
		session := strings.TrimSuffix(c.Session, "s")
		values := strings.Split(session, "-")
		if len(values) > 2 {
			return Config{}, ErrInvalid
		}
		n, e := number(values[0], 86400)
		if e != nil {
			return Config{}, ErrInvalid
		}
		c.From = n
		c.To = n
		if len(values) == 2 {
			n, e = number(values[1], 86400)
			if e != nil || n < c.From {
				return Config{}, ErrInvalid
			}
			c.To = n
		}
	} else if c.Session != "0rtt" && c.Session != "1rtt" {
		return Config{}, ErrInvalid
	}
	var padding []string
	for _, field := range fields[3:] {
		if len(field) < 20 {
			if len(c.Keys) > 0 {
				return Config{}, ErrInvalid
			}
			padding = append(padding, field)
			continue
		}
		if len(c.Keys) == 8 {
			return Config{}, ErrInvalid
		}
		key, e := base64.RawURLEncoding.Strict().DecodeString(field)
		if e != nil || base64.RawURLEncoding.EncodeToString(key) != field {
			return Config{}, ErrInvalid
		}
		if len(key) == 32 {
			if server {
				_, e = ecdh.X25519().NewPrivateKey(key)
			} else {
				_, e = ecdh.X25519().NewPublicKey(key)
			}
		} else if server && len(key) == 64 {
			_, e = mlkem.NewDecapsulationKey768(key)
		} else if !server && len(key) == 1184 {
			_, e = mlkem.NewEncapsulationKey768(key)
		} else {
			return Config{}, ErrInvalid
		}
		if e != nil {
			return Config{}, ErrInvalid
		}
		c.Keys = append(c.Keys, key)
	}
	c.Padding = strings.Join(padding, ".")
	if len(c.Keys) == 0 || !ValidPadding(c.Padding) {
		return Config{}, ErrInvalid
	}
	return c, nil
}
func ParseClient(value string) (Config, error) { return parse(value, false) }
func ParseServer(value string) (Config, error) { return parse(value, true) }
func (o Options) Validate() error {
	if len(o.Authentications) == 0 || len(o.Authentications) > 8 || o.ReuseSeconds > 86400 || o.ReuseSecondsMax != nil && (*o.ReuseSecondsMax < o.ReuseSeconds || *o.ReuseSecondsMax > 86400) {
		return ErrInvalid
	}
	if o.Mode != "native" && o.Mode != "xorpub" && o.Mode != "random" {
		return ErrInvalid
	}
	if o.RTT != "0rtt" && o.RTT != "1rtt" {
		return ErrInvalid
	}
	for _, a := range o.Authentications {
		if a != "x25519" && a != "mlkem768" {
			return ErrInvalid
		}
	}
	if !ValidPadding(o.ClientPadding) || !ValidPadding(o.ServerPadding) {
		return ErrInvalid
	}
	return nil
}
func publicKeys(c Config) ([][]byte, error) {
	keys := make([][]byte, len(c.Keys))
	for i, k := range c.Keys {
		if len(k) == 32 {
			key, e := ecdh.X25519().NewPrivateKey(k)
			if e != nil {
				return nil, ErrInvalid
			}
			keys[i] = key.PublicKey().Bytes()
		} else {
			key, e := mlkem.NewDecapsulationKey768(k)
			if e != nil {
				return nil, ErrInvalid
			}
			keys[i] = key.EncapsulationKey().Bytes()
		}
	}
	return keys, nil
}
func render(mode, session, padding string, keys [][]byte) string {
	fields := []string{prefix, mode, session}
	if padding != "" {
		fields = append(fields, strings.Split(padding, ".")...)
	}
	for _, k := range keys {
		fields = append(fields, base64.RawURLEncoding.EncodeToString(k))
	}
	return strings.Join(fields, ".")
}
func DeriveClient(server, rtt, padding string) (string, error) {
	c, e := ParseServer(server)
	if e != nil || rtt != "0rtt" && rtt != "1rtt" || !ValidPadding(padding) {
		return "", ErrInvalid
	}
	keys, e := publicKeys(c)
	if e != nil {
		return "", ErrInvalid
	}
	return render(c.Mode, rtt, padding, keys), nil
}
func (o Options) ValidatePair(server, client string) error {
	if o.Validate() != nil {
		return ErrInvalid
	}
	s, e := ParseServer(server)
	if e != nil {
		return ErrInvalid
	}
	c, e := ParseClient(client)
	if e != nil {
		return ErrInvalid
	}
	max := o.ReuseSeconds
	if o.ReuseSecondsMax != nil {
		max = *o.ReuseSecondsMax
	}
	if s.Mode != o.Mode || c.Mode != o.Mode || s.From != o.ReuseSeconds || s.To != max || c.Session != o.RTT || s.Padding != o.ServerPadding || c.Padding != o.ClientPadding || len(s.Keys) != len(o.Authentications) || len(c.Keys) != len(s.Keys) {
		return ErrInvalid
	}
	keys, e := publicKeys(s)
	if e != nil {
		return ErrInvalid
	}
	for i, key := range s.Keys {
		if (o.Authentications[i] == "x25519") != (len(key) == 32) || !bytes.Equal(keys[i], c.Keys[i]) {
			return ErrInvalid
		}
	}
	return nil
}

func (o Options) BuildPair(keys [][]byte) (server, client string, err error) {
	if o.Validate() != nil || len(keys) != len(o.Authentications) {
		return "", "", ErrInvalid
	}
	session := strconv.FormatUint(uint64(o.ReuseSeconds), 10)
	if o.ReuseSecondsMax != nil {
		session += "-" + strconv.FormatUint(uint64(*o.ReuseSecondsMax), 10)
	}
	server = render(o.Mode, session+"s", o.ServerPadding, keys)
	client, err = DeriveClient(server, o.RTT, o.ClientPadding)
	if err != nil || o.ValidatePair(server, client) != nil {
		return "", "", ErrInvalid
	}
	return server, client, nil
}
