package acmeissuer

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/miekg/dns"
)

type dnsRoundTripFunc func(*http.Request) (*http.Response, error)

func (f dnsRoundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func visibilityProof() DNSProof {
	return DNSProof{Intent: testIntent(), Name: "_acme-challenge." + testIntent().ServerName, Value: base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{1}, 32))}
}
func dnsResponse(message *dns.Msg) *http.Response {
	body, _ := message.Pack()
	return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/dns-message"}}, Body: io.NopCloser(bytes.NewReader(body))}
}
func readDNSQuestion(t *testing.T, r *http.Request) *dns.Msg {
	t.Helper()
	if r.URL.String() != publicDOH || r.Method != "POST" || r.Header.Get("Content-Type") != "application/dns-message" || r.Header.Get("Accept") != "application/dns-message" || r.Header.Get("Authorization") != "" {
		t.Fatal("unsafe resolver request")
	}
	raw, _ := io.ReadAll(r.Body)
	var question dns.Msg
	if question.Unpack(raw) != nil || len(question.Question) != 1 || question.Question[0].Qtype != dns.TypeTXT || question.CheckingDisabled {
		t.Fatal("invalid query")
	}
	return &question
}
func TestPublicTXTVisibilityUsesWireChunksAndBoundedObservation(t *testing.T) {
	proof := visibilityProof()
	calls := 0
	resolver := newPublicTXTResolver(dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		q := readDNSQuestion(t, r)
		m := new(dns.Msg)
		m.SetReply(q)
		m.AuthenticatedData = true
		m.Answer = []dns.RR{
			&dns.TXT{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeTXT, Class: dns.ClassINET, Ttl: 120}, Txt: []string{"unrelated"}},
			&dns.TXT{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeTXT, Class: dns.ClassINET, Ttl: 60}, Txt: []string{proof.Value[:20], proof.Value[20:]}},
		}
		response := dnsResponse(m)
		response.Header.Set("Age", "10")
		return response, nil
	}))
	got := resolver.observe(context.Background(), proof)
	if got.State != "visible" || got.TTL != 50 || !got.DNSSECVerified || got.ObservedAt > time.Now().Unix() || calls != 1 {
		t.Fatalf("visibility %+v calls=%d", got, calls)
	}
}
func TestPublicTXTVisibilityRejectsUnboundAndIncompleteEvidence(t *testing.T) {
	for _, mode := range []string{"foreign-question", "wrong-id", "not-response", "truncated", "disabled-validation", "servfail", "bad-media", "oversize", "malformed", "redirect", "foreign-txt", "alias", "nxdomain", "empty", "wrong-value", "expired", "bad-age"} {
		t.Run(mode, func(t *testing.T) {
			proof := visibilityProof()
			calls := 0
			resolver := newPublicTXTResolver(dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
				calls++
				q := readDNSQuestion(t, r)
				m := new(dns.Msg)
				m.SetReply(q)
				rr := &dns.TXT{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeTXT, Class: dns.ClassINET, Ttl: 60}, Txt: []string{proof.Value}}
				m.Answer = []dns.RR{rr}
				switch mode {
				case "foreign-question":
					m.Question[0].Name = "foreign.invalid."
				case "wrong-id":
					m.Id++
				case "not-response":
					m.Response = false
				case "truncated":
					m.Truncated = true
				case "disabled-validation":
					m.CheckingDisabled = true
				case "servfail":
					m.Rcode = dns.RcodeServerFailure
				case "foreign-txt":
					rr.Hdr.Name = "foreign.invalid."
				case "alias":
					m.Answer = []dns.RR{&dns.CNAME{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeCNAME, Class: dns.ClassINET, Ttl: 60}, Target: "foreign.invalid."}}
				case "nxdomain":
					m.Rcode = dns.RcodeNameError
					m.Answer = nil
				case "empty":
					m.Answer = nil
				case "wrong-value":
					rr.Txt = []string{"wrong"}
				}
				res := dnsResponse(m)
				switch mode {
				case "bad-media":
					res.Header.Set("Content-Type", "text/html")
				case "oversize":
					res.Body = io.NopCloser(strings.NewReader(strings.Repeat("a", 65536)))
				case "malformed":
					res.Body = io.NopCloser(strings.NewReader("broken"))
				case "redirect":
					res.StatusCode = 302
					res.Header.Set("Location", "https://foreign.invalid")
				case "expired":
					res.Header.Set("Age", "60")
				case "bad-age":
					res.Header.Set("Age", "-1")
				}
				return res, nil
			}))
			got := resolver.observe(context.Background(), proof)
			want := "unavailable"
			switch mode {
			case "alias":
				want = "alias"
			case "nxdomain", "empty", "wrong-value":
				want = "missing"
			case "expired":
				want = "visible"
			}
			if got.State != want || got.TTL != 0 || calls != 1 {
				t.Fatalf("%+v calls=%d", got, calls)
			}
		})
	}
}
func TestPublicTXTVisibilityInvalidInputAndCancellation(t *testing.T) {
	calls := 0
	resolver := newPublicTXTResolver(dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		<-r.Context().Done()
		return nil, r.Context().Err()
	}))
	proof := visibilityProof()
	bad := proof
	bad.Name = "arbitrary.invalid"
	if resolver.observe(context.Background(), bad).State != "unavailable" || calls != 0 {
		t.Fatal("invalid query sent")
	}
	bad = proof
	bad.Value = "a" // not a SHA-256 digest
	if resolver.observe(context.Background(), bad).State != "unavailable" || calls != 0 {
		t.Fatal("invalid digest sent")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if resolver.observe(ctx, proof).State != "unavailable" {
		t.Fatal("cancel ignored")
	}
}
