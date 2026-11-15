// Package echconfig validates the private Xray ECH keyset without exposing errors
// containing key material. Protocol negotiation remains owned by Xray/Go TLS.
package echconfig

import (
	"bytes"
	"crypto/ecdh"
	"encoding/base64"
	"errors"
	"net"
	"strings"

	xtls "github.com/xtls/xray-core/transport/internet/tls"
	"golang.org/x/crypto/cryptobyte"
)

// PublicList checks the private/public X25519 binding before a listener starts.
// This initial product format uses one key and the standard HKDF-SHA256 suite.
func parse(encoded string) (string, string, error) {
	fail := errors.New("invalid ECH keyset")
	if encoded == "" || len(encoded) > 4096 {
		return "", "", fail
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || base64.StdEncoding.EncodeToString(raw) != encoded {
		return "", "", fail
	}
	keys, err := xtls.ConvertToGoECHKeys(raw)
	if err != nil || len(keys) != 1 {
		return "", "", fail
	}
	key := keys[0]
	private, err := ecdh.X25519().NewPrivateKey(key.PrivateKey)
	if err != nil {
		return "", "", fail
	}
	record := cryptobyte.String(key.Config)
	var version, kem uint16
	var content, public, suites, extensions cryptobyte.String
	var id, max uint8
	var name cryptobyte.String
	if !record.ReadUint16(&version) || version != 0xfe0d || !record.ReadUint16LengthPrefixed(&content) || !record.Empty() || !content.ReadUint8(&id) || !content.ReadUint16(&kem) || kem != 0x20 || !content.ReadUint16LengthPrefixed(&public) || !bytes.Equal(public, private.PublicKey().Bytes()) || !content.ReadUint16LengthPrefixed(&suites) || len(suites) == 0 || len(suites)%4 != 0 || !content.ReadUint8(&max) || !content.ReadUint8LengthPrefixed(&name) || !content.ReadUint16LengthPrefixed(&extensions) || !content.Empty() || len(extensions) != 0 {
		return "", "", fail
	}
	for !suites.Empty() {
		var kdf, aead uint16
		if !suites.ReadUint16(&kdf) || !suites.ReadUint16(&aead) || kdf != 1 || aead < 1 || aead > 3 {
			return "", "", fail
		}
	}
	host := string(name)
	if len(host) == 0 || len(host) > 253 || net.ParseIP(host) != nil || host != strings.ToLower(host) || !strings.Contains(host, ".") {
		return "", "", fail
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return "", "", fail
		}
		for _, c := range label {
			if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
				return "", "", fail
			}
		}
	}
	var list cryptobyte.Builder
	list.AddUint16LengthPrefixed(func(b *cryptobyte.Builder) { b.AddBytes(key.Config) })
	data, err := list.Bytes()
	if err != nil {
		return "", "", fail
	}
	return base64.StdEncoding.EncodeToString(data), host, nil
}

// Options is public configuration; the private keyset lives outside settings.
type Options struct {
	PublicName string `json:"public_name"`
}

func PublicList(encoded string) (string, error) { public, _, err := parse(encoded); return public, err }
func ValidatePair(options *Options, keys, public string) error {
	list, name, err := parse(keys)
	if err != nil || options == nil || options.PublicName != name || list != public {
		return errors.New("invalid ECH configuration")
	}
	return nil
}
