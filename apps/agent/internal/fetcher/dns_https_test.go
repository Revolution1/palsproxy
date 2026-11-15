package fetcher

import (
	"context"
	"golang.org/x/net/dns/dnsmessage"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func dnsFixture(t *testing.T, change func(*dnsmessage.Message), status int) *httptest.Server {
	t.Helper()
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/dns-message" || r.Header.Get("Accept") != "application/dns-message" {
			t.Error("invalid DoH request")
		}
		data, _ := io.ReadAll(r.Body)
		var query dnsmessage.Message
		if err := query.Unpack(data); err != nil {
			t.Error(err)
			return
		}
		answer := dnsmessage.Message{Header: dnsmessage.Header{ID: query.ID, Response: true}, Questions: query.Questions}
		if query.Questions[0].Type == dnsmessage.TypeA {
			answer.Answers = []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: query.Questions[0].Name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET}, Body: &dnsmessage.AResource{A: [4]byte{93, 184, 216, 34}}}}
		}
		if change != nil {
			change(&answer)
		}
		body, err := answer.Pack()
		if err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "application/dns-message")
		w.WriteHeader(status)
		_, _ = w.Write(body)
	}))
	t.Cleanup(server.Close)
	return server
}
func TestHTTPSDNSAndPinnedSourcePolicy(t *testing.T) {
	server := dnsFixture(t, nil, 200)
	resolver := httpsDNSResolver(server.URL, server.Client())
	addresses, err := resolver(context.Background(), "ip", "source.example.invalid")
	if err != nil || len(addresses) != 1 || addresses[0].IP.String() != "93.184.216.34" {
		t.Fatal("unexpected DNS result", err)
	}
	// A trusted resolver may still return an unsafe address: Fetch must reject it.
	reserved := dnsFixture(t, func(m *dnsmessage.Message) {
		for i := range m.Answers {
			m.Answers[i].Body = &dnsmessage.AResource{A: [4]byte{198, 18, 0, 1}}
		}
	}, 200)
	f := New()
	f.resolve = httpsDNSResolver(reserved.URL, reserved.Client())
	dialed := false
	f.dial = func(context.Context, string, string) (net.Conn, error) { dialed = true; return nil, nil }
	if _, err := f.Fetch(context.Background(), "https://source.example.invalid/private"); err == nil {
		t.Fatal("reserved address accepted")
	}
	if dialed {
		t.Fatal("unsafe destination was dialed")
	}
}
func TestHTTPSDNSRejectsMismatchStatusAndUntrustedTLS(t *testing.T) {
	for name, change := range map[string]func(*dnsmessage.Message){"id": func(m *dnsmessage.Message) { m.ID++ }, "question": func(m *dnsmessage.Message) { m.Questions[0].Name, _ = dnsmessage.NewName("different.invalid.") }, "truncated": func(m *dnsmessage.Message) { m.Truncated = true }} {
		t.Run(name, func(t *testing.T) {
			s := dnsFixture(t, change, 200)
			if _, err := httpsDNSResolver(s.URL, s.Client())(context.Background(), "ip", "source.example.invalid"); err == nil {
				t.Fatal("invalid DNS response accepted")
			}
		})
	}
	s := dnsFixture(t, nil, 302)
	if _, err := httpsDNSResolver(s.URL, s.Client())(context.Background(), "ip", "source.example.invalid"); err == nil {
		t.Fatal("redirect status accepted")
	}
	trusted := dnsFixture(t, nil, 200)
	f, err := NewWithHTTPSDNS(trusted.URL)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.resolve(context.Background(), "ip", "source.example.invalid"); err == nil {
		t.Fatal("untrusted TLS accepted")
	}
	for _, endpoint := range []string{"http://resolver.invalid/dns-query", "https://user:secret@resolver.invalid/dns-query", "https://resolver.invalid/dns-query?token=secret", "https://resolver.invalid/#fragment"} {
		if _, err := NewWithHTTPSDNS(endpoint); err == nil {
			t.Fatal("invalid operator endpoint accepted")
		}
	}
}
