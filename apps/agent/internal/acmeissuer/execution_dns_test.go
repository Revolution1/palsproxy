package acmeissuer

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/miekg/dns"
)

func TestOrderDNSUsesRetainedOrderAndCurrentAccount(t *testing.T) {
	f, store, input, creates, _, _ := executionFixture(t, false)
	defer store.Close()
	ctx := context.Background()
	if _, err := store.ReadOrderDNS(ctx, input); !errors.Is(err, ErrExecutionMissing) {
		t.Fatalf("missing claim: %v", err)
	}
	if _, err := store.ExecuteCreate(ctx, input); err != nil {
		t.Fatal(err)
	}
	reads := 0
	token := base64.RawURLEncoding.EncodeToString([]byte("unique-domain-validation-token"))
	f.dnsHandler = func(w http.ResponseWriter, r *http.Request) {
		reads++
		var jws struct{ Protected, Payload string }
		if json.NewDecoder(r.Body).Decode(&jws) != nil || jws.Payload != "" {
			t.Error("read must use POST-as-GET")
		}
		header, _ := base64.RawURLEncoding.DecodeString(jws.Protected)
		var bound map[string]any
		json.Unmarshal(header, &bound)
		if bound["kid"] != input.AccountURL || bound["url"] != f.server.URL+r.URL.Path {
			t.Error("wrong account or endpoint")
		}
		if r.URL.Path == "/order/1" {
			w.Header().Set("Location", f.server.URL+"/order/1")
			json.NewEncoder(w).Encode(map[string]any{"status": "pending", "identifiers": []map[string]string{{"type": "dns", "value": input.ServerName}}, "authorizations": []string{f.server.URL + "/authz/1"}, "finalize": f.server.URL + "/finalize/1"})
		} else {
			json.NewEncoder(w).Encode(map[string]any{"status": "pending", "identifier": map[string]string{"type": "dns", "value": input.ServerName}, "challenges": []map[string]string{{"type": "dns-01", "url": f.server.URL + "/challenge/1", "status": "pending", "token": token}}})
		}
	}
	secret := strings.Repeat("issuer-test-", 4)
	call := func(value any, paths ...string) *httptest.ResponseRecorder {
		path := "/v1/orders/dns"
		if len(paths) > 0 {
			path = paths[0]
		}
		raw, _ := json.Marshal(value)
		r := httptest.NewRequest("POST", path, bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+secret)
		w := httptest.NewRecorder()
		Handler(secret, store).ServeHTTP(w, r)
		return w
	}
	w := call(input)
	if w.Code != 200 {
		t.Fatalf("dns status %d: %s", w.Code, w.Body.String())
	}
	var result OrderDNSReceipt
	if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Proof.Name != "_acme-challenge."+input.ServerName || len(result.Proof.Value) != 43 || result.OrderURL != f.server.URL+"/order/1" || result.ClaimID != input.ClaimID || reads != 2 || creates.Load() != 1 {
		t.Fatalf("unexpected proof: %+v reads=%d", result, reads)
	}
	store.publicDNS = newPublicTXTResolver(dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		q := readDNSQuestion(t, r)
		m := new(dns.Msg)
		m.SetReply(q)
		m.Answer = []dns.RR{&dns.TXT{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeTXT, Class: dns.ClassINET, Ttl: 60}, Txt: []string{result.Proof.Value}}}
		return dnsResponse(m), nil
	}))
	visible := call(input, "/v1/orders/dns-visibility")
	var visibility OrderDNSVisibilityReceipt
	if visible.Code != 200 || json.Unmarshal(visible.Body.Bytes(), &visibility) != nil || visibility.Visibility.State != "visible" || visibility.ClaimID != input.ClaimID {
		t.Fatalf("visibility endpoint: %d %s", visible.Code, visible.Body.String())
	}
	changed := input
	changed.ClaimID = uuid.NewString()
	if call(changed).Code != 404 || reads != 4 {
		t.Fatal("unknown claim contacted CA")
	}
	changed = input
	changed.NodeRevision++
	if call(changed).Code != 409 || reads != 4 {
		t.Fatal("changed intent contacted CA")
	}
	f.mode.Store("revoked")
	if response := call(input); response.Code != 503 || reads != 4 || creates.Load() != 1 {
		t.Fatalf("revoked account: status=%d reads=%d creates=%d", response.Code, reads, creates.Load())
	}
	if _, err := store.LookupOrder(ctx, input); err != nil {
		t.Fatal("factual receipt lost after revocation", err)
	}
}

func TestUnknownOrderCannotProduceDNSProof(t *testing.T) {
	_, store, input, creates, _, _ := executionFixture(t, true)
	defer store.Close()
	_, _ = store.ExecuteCreate(context.Background(), input)
	if _, err := store.ReadOrderDNS(context.Background(), input); !errors.Is(err, ErrExecutionConflict) || creates.Load() != 1 {
		t.Fatalf("unknown order advanced: %v", err)
	}
}
