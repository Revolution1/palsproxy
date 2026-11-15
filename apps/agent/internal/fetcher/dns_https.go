package fetcher

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// NewWithHTTPSDNS selects an operator-owned resolver. Source requests still use
// the same public-IP validation and pinned direct HTTPS dialer as New.
func NewWithHTTPSDNS(endpoint string) (*Fetcher, error) {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("invalid HTTPS DNS endpoint")
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12}, TLSHandshakeTimeout: 5 * time.Second, ResponseHeaderTimeout: 5 * time.Second, MaxResponseHeaderBytes: 16384}
	client := &http.Client{Transport: transport, Timeout: 6 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	f := New()
	f.resolve = httpsDNSResolver(endpoint, client)
	return f, nil
}
func httpsDNSResolver(endpoint string, client *http.Client) func(context.Context, string, string) ([]net.IPAddr, error) {
	return func(ctx context.Context, _ string, host string) ([]net.IPAddr, error) {
		name, err := dnsmessage.NewName(host + ".")
		if err != nil {
			return nil, err
		}
		var addresses []net.IPAddr
		for _, kind := range []dnsmessage.Type{dnsmessage.TypeA, dnsmessage.TypeAAAA} {
			query := dnsmessage.Message{Header: dnsmessage.Header{RecursionDesired: true}, Questions: []dnsmessage.Question{{Name: name, Type: kind, Class: dnsmessage.ClassINET}}}
			packet, err := query.Pack()
			if err != nil {
				return nil, err
			}
			request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(packet))
			if err != nil {
				return nil, err
			}
			request.Header.Set("Content-Type", "application/dns-message")
			request.Header.Set("Accept", "application/dns-message")
			response, err := client.Do(request)
			if err != nil {
				return nil, err
			}
			data, readErr := io.ReadAll(io.LimitReader(response.Body, 65537))
			response.Body.Close()
			media, _, mediaErr := mime.ParseMediaType(response.Header.Get("Content-Type"))
			if readErr != nil || response.StatusCode != 200 || mediaErr != nil || media != "application/dns-message" || len(data) > 65535 {
				return nil, errors.New("invalid HTTPS DNS response")
			}
			var answer dnsmessage.Message
			if answer.Unpack(data) != nil || !answer.Response || answer.Truncated || answer.ID != query.ID || len(answer.Questions) != 1 || answer.Questions[0] != query.Questions[0] {
				return nil, errors.New("invalid DNS response")
			}
			if answer.RCode == dnsmessage.RCodeNameError {
				continue
			}
			if answer.RCode != dnsmessage.RCodeSuccess {
				return nil, errors.New("DNS query failed")
			}
			names := map[dnsmessage.Name]bool{name: true}
			for i := 0; i < 16; i++ {
				changed := false
				for _, a := range answer.Answers {
					if cname, ok := a.Body.(*dnsmessage.CNAMEResource); ok && names[a.Header.Name] && !names[cname.CNAME] {
						names[cname.CNAME] = true
						changed = true
					}
				}
				if !changed {
					break
				}
			}
			for _, a := range answer.Answers {
				if !names[a.Header.Name] || a.Header.Class != dnsmessage.ClassINET {
					continue
				}
				switch body := a.Body.(type) {
				case *dnsmessage.AResource:
					if kind == dnsmessage.TypeA {
						addresses = append(addresses, net.IPAddr{IP: net.IP(body.A[:])})
					}
				case *dnsmessage.AAAAResource:
					if kind == dnsmessage.TypeAAAA {
						addresses = append(addresses, net.IPAddr{IP: net.IP(body.AAAA[:])})
					}
				}
			}
		}
		if len(addresses) == 0 {
			return nil, errors.New("no DNS addresses")
		}
		return addresses, nil
	}
}
