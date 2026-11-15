package core

import (
	"crypto/tls"
	"net"

	aTLS "github.com/sagernet/sing/common/tls"
)

// Adapt the protocol library's TLS interface using the standard TLS engine.
type standardTLSConfig struct{ config *tls.Config }

func (c *standardTLSConfig) ServerName() string               { return c.config.ServerName }
func (c *standardTLSConfig) SetServerName(name string)        { c.config.ServerName = name }
func (c *standardTLSConfig) NextProtos() []string             { return c.config.NextProtos }
func (c *standardTLSConfig) SetNextProtos(protocols []string) { c.config.NextProtos = protocols }
func (c *standardTLSConfig) STDConfig() (*tls.Config, error)  { return c.config, nil }
func (c *standardTLSConfig) Client(conn net.Conn) (aTLS.Conn, error) {
	return tls.Client(conn, c.config), nil
}
func (c *standardTLSConfig) Server(conn net.Conn) (aTLS.Conn, error) {
	return tls.Server(conn, c.config), nil
}
func (c *standardTLSConfig) Clone() aTLS.Config { return &standardTLSConfig{config: c.config.Clone()} }
func (c *standardTLSConfig) Start() error       { return nil }
func (c *standardTLSConfig) Close() error       { return nil }
