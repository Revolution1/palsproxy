// Package mierupattern validates the upstream Mieru traffic-pattern format.
package mierupattern

import (
	"encoding/base64"
	"errors"
	"strings"

	"github.com/enfein/mieru/v3/apis/trafficpattern"
)

func Parse(encoded string) (*trafficpattern.Config, error) {
	fail := errors.New("invalid Mieru traffic pattern")
	if encoded == "" {
		return trafficpattern.NewConfig(nil)
	}
	if len(encoded) > 8192 || strings.ContainsAny(encoded, "\r\n\t ") {
		return nil, fail
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || base64.StdEncoding.EncodeToString(raw) != encoded {
		return nil, fail
	}
	pattern, err := trafficpattern.Decode(encoded)
	if err != nil || len(pattern.ProtoReflect().GetUnknown()) != 0 {
		return nil, fail
	}
	config, err := trafficpattern.NewConfig(pattern)
	if err != nil {
		return nil, fail
	}
	return config, nil
}
