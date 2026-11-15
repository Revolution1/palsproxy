package control

import (
	"errors"
	"net"
	"net/http"
	"net/url"
	"time"
)

// Origin validates an operator-configured panel origin, never a remotely supplied URL.
// Local HTTP requires an explicit opt-in and a literal loopback address.
func Origin(raw string, allowLocalHTTP bool) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return nil, errors.New("invalid panel origin")
	}
	if u.Scheme != "https" {
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "http" || !allowLocalHTTP || ip == nil || !ip.IsLoopback() {
			return nil, errors.New("panel requires HTTPS")
		}
	}
	u.Path = ""
	return u, nil
}

// Client never forwards machine credentials through redirects or ambient proxies.
func Client() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.TLSHandshakeTimeout = 10 * time.Second
	transport.ResponseHeaderTimeout = 15 * time.Second
	return &http.Client{
		Transport:     transport,
		Timeout:       30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}
