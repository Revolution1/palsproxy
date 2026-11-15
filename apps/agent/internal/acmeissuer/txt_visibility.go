package acmeissuer

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/miekg/dns"
	"palsproxy/agent/internal/certrequest"
)

const publicDOH = "https://cloudflare-dns.com/dns-query"

var sharedPublicTXTResolver = defaultPublicTXTResolver()

type TXTVisibility struct {
	State          string `json:"state"`
	ObservedAt     int64  `json:"observed_at"`
	TTL            uint32 `json:"ttl"`
	DNSSECVerified bool   `json:"dnssec_verified"`
}
type publicTXTResolver struct{ client *http.Client }

func newPublicTXTResolver(transport http.RoundTripper) *publicTXTResolver {
	return &publicTXTResolver{client: &http.Client{Transport: transport, Timeout: 5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return ErrUnavailable }}}
}
func defaultPublicTXTResolver() *publicTXTResolver {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	return newPublicTXTResolver(transport)
}

// One fixed recursive resolver observation, not proof of all CA vantage points.
// Use the mature wire parser so TXT chunks and DNS compression are not hand parsed.
func (r *publicTXTResolver) observe(ctx context.Context, proof DNSProof) TXTVisibility {
	result := TXTVisibility{State: "unavailable", ObservedAt: time.Now().Unix()}
	if certrequest.ValidateIntent(proof.Intent) != nil || proof.Name != "_acme-challenge."+proof.ServerName || len(proof.Name) > 253 {
		return result
	}
	digest, err := base64.RawURLEncoding.DecodeString(proof.Value)
	if err != nil || len(digest) != 32 || base64.RawURLEncoding.EncodeToString(digest) != proof.Value {
		return result
	}
	question := new(dns.Msg)
	question.SetQuestion(dns.Fqdn(proof.Name), dns.TypeTXT)
	question.Id = 0
	question.SetEdns0(1232, true)
	body, err := question.Pack()
	if err != nil {
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", publicDOH, bytes.NewReader(body))
	if err != nil {
		return result
	}
	req.Header.Set("Accept", "application/dns-message")
	req.Header.Set("Content-Type", "application/dns-message")
	req.Header.Set("Cache-Control", "no-cache")
	response, err := r.client.Do(req)
	if err != nil {
		return result
	}
	defer response.Body.Close()
	contentType, _, err := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if response.StatusCode != 200 || err != nil || contentType != "application/dns-message" {
		return result
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 65536))
	if err != nil || len(data) > 65535 {
		return result
	}
	var answer dns.Msg
	if answer.Unpack(data) != nil || !answer.Response || answer.Id != question.Id || answer.Opcode != dns.OpcodeQuery || answer.Truncated || answer.CheckingDisabled || len(answer.Question) != 1 || answer.Question[0].Qtype != dns.TypeTXT || answer.Question[0].Qclass != dns.ClassINET || !strings.EqualFold(answer.Question[0].Name, question.Question[0].Name) || len(answer.Answer) > 256 {
		return result
	}
	if answer.Rcode != dns.RcodeSuccess && answer.Rcode != dns.RcodeNameError {
		return result
	}
	age := uint64(0)
	if raw := response.Header.Get("Age"); raw != "" {
		age, err = strconv.ParseUint(raw, 10, 32)
		if err != nil {
			return result
		}
	}
	result.ObservedAt = time.Now().Unix()
	result.DNSSECVerified = answer.AuthenticatedData
	if answer.Rcode == dns.RcodeNameError {
		if len(answer.Answer) > 0 {
			return TXTVisibility{State: "unavailable", ObservedAt: result.ObservedAt}
		}
		result.State = "missing"
		return result
	}
	found := false
	ttl := uint32(^uint32(0))
	for _, rr := range answer.Answer {
		if rr.Header().Class != dns.ClassINET {
			return TXTVisibility{State: "unavailable", ObservedAt: result.ObservedAt}
		}
		switch rr := rr.(type) {
		case *dns.CNAME, *dns.DNAME:
			// The managed flow does not authorize following a delegated challenge alias.
			result.State = "alias"
			return result
		case *dns.TXT:
			if !strings.EqualFold(rr.Hdr.Name, question.Question[0].Name) {
				return TXTVisibility{State: "unavailable", ObservedAt: result.ObservedAt}
			}
			if strings.Join(rr.Txt, "") == proof.Value {
				found = true
				if rr.Hdr.Ttl < ttl {
					ttl = rr.Hdr.Ttl
				}
			}
		case *dns.RRSIG:
			// DNSSEC validation is performed by the recursive resolver (AD), not here.
		default:
			return TXTVisibility{State: "unavailable", ObservedAt: result.ObservedAt}
		}
	}
	result.State = "missing"
	if found {
		result.State = "visible"
		if age < uint64(ttl) {
			result.TTL = ttl - uint32(age)
		}
	}
	return result
}

type OrderDNSVisibilityReceipt struct {
	OrderDNSReceipt
	Visibility TXTVisibility `json:"visibility"`
}

func (s *AccountStore) ReadOrderDNSVisibility(ctx context.Context, input CreateClaim) (OrderDNSVisibilityReceipt, error) {
	receipt, err := s.ReadOrderDNS(ctx, input)
	if err != nil {
		return OrderDNSVisibilityReceipt{}, err
	}
	result := OrderDNSVisibilityReceipt{OrderDNSReceipt: receipt}
	if receipt.Proof.AuthorizationState == "valid" {
		result.Visibility = TXTVisibility{State: "not_required", ObservedAt: time.Now().Unix()}
		return result, nil
	}
	resolver := s.publicDNS
	if resolver == nil {
		resolver = sharedPublicTXTResolver
	}
	result.Visibility = resolver.observe(ctx, receipt.Proof)
	return result, nil
}
