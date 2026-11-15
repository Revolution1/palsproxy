package naive

import (
	"io"
	"net"
	"net/http"
)

// Keep the upstream optional HTTP/3 error hook at its default for HTTP/1 and HTTP/2.
var WrapError func(error) error

func PaddingHeader() string          { return generatePaddingHeader() }
func NewConn(conn net.Conn) net.Conn { return &naiveConn{Conn: conn} }
func NewHTTP2Conn(reader io.Reader, writer io.Writer, flusher http.Flusher, remote net.Addr) net.Conn {
	return &naiveH2Conn{reader: reader, writer: writer, flusher: flusher, remoteAddress: remote}
}
