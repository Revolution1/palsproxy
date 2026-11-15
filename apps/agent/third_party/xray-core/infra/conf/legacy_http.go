package conf

import (
	"github.com/xtls/xray-core/transport/internet/http"
	"google.golang.org/protobuf/proto"
)

// HTTPConfig exposes only the modeled legacy H2 host/path options.
// Transport source provenance is in transport/internet/http/UPSTREAM.md.
type HTTPConfig struct {
	Host *StringList `json:"host"`
	Path string      `json:"path"`
}

func (c *HTTPConfig) Build() (proto.Message, error) {
	config := &http.Config{Path: c.Path}
	if c.Host != nil {
		config.Host = append([]string(nil), (*c.Host)...)
	}
	return config, nil
}
