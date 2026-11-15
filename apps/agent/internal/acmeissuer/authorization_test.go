package acmeissuer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAuthorizationObservationSeparatesTerminalEvidenceFromUnavailable(t *testing.T) {
	for _, item := range []struct{ mode, state, reason string }{
		{"", "pending", ""}, {"valid", "valid", ""}, {"invalid", "failed", "authorization_invalid"}, {"revoked", "failed", "authorization_revoked"}, {"deactivated", "failed", "authorization_deactivated"}, {"expired", "failed", "authorization_expired"}, {"expired-status", "failed", "authorization_expired"}, {"order-invalid", "failed", "order_invalid"}, {"order-expired", "failed", "order_expired"},
	} {
		t.Run(item.mode, func(t *testing.T) {
			f, accepts := dnsFixture(t, item.mode)
			f.mode = item.mode
			r, e := f.orders.ObserveAuthorization(context.Background(), testIntent(), f.server.URL+"/order/1")
			if e != nil || r.State != item.state || r.Reason != item.reason || r.AuthorizationURL != f.server.URL+"/authz/1" || accepts.Load() != 0 || f.creates.Load() != 0 {
				t.Fatalf("%+v %v", r, e)
			}
		})
	}
	for _, mode := range []string{"wrong-name", "wildcard", "unknown-status"} {
		f, _ := dnsFixture(t, mode)
		if _, e := f.orders.ObserveAuthorization(context.Background(), testIntent(), f.server.URL+"/order/1"); !errors.Is(e, ErrAuthorization) {
			t.Fatal("unbound status accepted", mode, e)
		}
	}
	f, _ := dnsFixture(t, "")
	f.challengeHandler = func(w http.ResponseWriter, r *http.Request, p string) { w.WriteHeader(503) }
	if _, e := f.orders.ObserveAuthorization(context.Background(), testIntent(), f.server.URL+"/order/1"); !errors.Is(e, ErrUnavailable) {
		t.Fatal("network failure treated as CA failure", e)
	}
}
func TestAuthorizationEndpointBindsOriginalClaimAndRejectsUnavailableAccount(t *testing.T) {
	x := newChallengeFixture(t, false)
	defer x.store.Close()
	secret := strings.Repeat("issuer-authz-test", 3)
	call := func() *httptest.ResponseRecorder {
		raw, _ := json.Marshal(x.input.CreateClaim)
		r := httptest.NewRequest("POST", "/v1/orders/authorization", bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+secret)
		w := httptest.NewRecorder()
		Handler(secret, x.store).ServeHTTP(w, r)
		return w
	}
	x.valid.Store(true)
	w := call()
	var result AuthorizationReceipt
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Authorization.State != "valid" || result.ClaimID != x.input.ClaimID || x.accepts.Load() != 0 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	x.f.mode.Store("revoked")
	if w = call(); w.Code != 503 {
		t.Fatal("account revoke became terminal domain evidence", w.Code)
	}
}
