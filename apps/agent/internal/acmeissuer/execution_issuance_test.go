package acmeissuer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestIssuanceLedgerNeverRepeatsFinalizeAfterLossOrRestart(t *testing.T) {
	for _, mode := range []string{"", "lost"} {
		t.Run(mode, func(t *testing.T) {
			f, s, input, creates, dir, id := executionFixture(t, false)
			ca := newIssuanceFixture(t)
			ca.outcome = mode
			input.Public = ca.input
			if _, err := s.ExecuteCreate(context.Background(), input); err != nil {
				t.Fatal(err)
			}
			install := func() {
				next := s.transport
				fake := ca.orders.client.HTTPClient.Transport.(*boundedTransport).next
				s.transport = dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
					switch r.URL.Path {
					case "/order/1", "/authz/1", "/finalize/1", "/cert/1":
						res, err := fake.RoundTrip(r)
						if err != nil {
							return nil, err
						}
						raw, err := io.ReadAll(res.Body)
						res.Body.Close()
						if err != nil {
							return nil, err
						}
						res.Body = io.NopCloser(strings.NewReader(strings.ReplaceAll(string(raw), ca.server.URL, f.server.URL)))
						res.Header.Set("Location", f.server.URL+"/order/1")
						return res, nil
					default:
						return next.RoundTrip(r)
					}
				})
			}
			install()
			secret := strings.Repeat("issuance-test-token", 3)
			call := func(handler http.Handler, path string, raw []byte, auth bool) *httptest.ResponseRecorder {
				request := httptest.NewRequest("POST", path, bytes.NewReader(raw))
				request.Header.Set("Content-Type", "application/json")
				if auth {
					request.Header.Set("Authorization", "Bearer "+secret)
				}
				response := httptest.NewRecorder()
				handler.ServeHTTP(response, request)
				return response
			}
			raw, _ := json.Marshal(input)
			if r := call(Handler(secret, s), "/v1/orders/issue", raw, true); r.Code != 503 || !strings.Contains(r.Body.String(), "issuer_trust_not_configured") || ca.finalizes != 0 {
				t.Fatal("unconfigured issuer submitted", r.Code)
			}
			handler := HandlerWithTrust(secret, s, ca.roots)
			if r := call(handler, "/v1/orders/issue", raw, false); r.Code != 401 {
				t.Fatal("missing token accepted", r.Code)
			}
			extra := append(append([]byte{}, raw[:len(raw)-1]...), []byte(`,"roots":"remote"}`)...)
			if r := call(handler, "/v1/orders/issue", extra, true); r.Code != 400 || ca.finalizes != 0 {
				t.Fatal("request supplied trust roots", r.Code)
			}
			if mode == "lost" {
				if r := call(handler, "/v1/orders/issue", raw, true); r.Code != 200 || !strings.Contains(r.Body.String(), `"issuance_state":"submitted"`) {
					t.Fatalf("HTTP issue %d %s", r.Code, r.Body.String())
				}
			}
			var wg sync.WaitGroup
			for range 4 {
				wg.Add(1)
				go func() {
					defer wg.Done()
					r, err := s.ExecuteIssuance(context.Background(), input, ca.roots)
					if err != nil || (mode == "lost" && r.IssuanceState != "submitted") || (mode == "" && r.IssuanceState != "issued") {
						t.Errorf("receipt %s %v", r.IssuanceState, err)
					}
				}()
			}
			wg.Wait()
			if ca.finalizes != 1 || creates.Load() != 1 {
				t.Fatal("duplicate issuance")
			}
			s.Close()
			s = openTestAccount(t, f, dir, id)
			defer s.Close()
			install()
			if _, err := s.ExecuteIssuance(context.Background(), input, ca.roots); err != nil || ca.finalizes != 1 {
				t.Fatal("restart resubmitted", err)
			}
			recovered, err := s.RecoverIssuance(context.Background(), input, ca.roots)
			if err != nil || recovered.IssuanceState != "issued" || recovered.Certificate == nil || ca.finalizes != 1 {
				t.Fatalf("%+v %v", recovered, err)
			}
			handler = HandlerWithTrust(secret, s, ca.roots)
			for _, path := range []string{"/v1/orders/issue", "/v1/orders/issue-recover", "/v1/orders/issue-lookup"} {
				r := call(handler, path, raw, true)
				if r.Code != 200 || !strings.Contains(r.Body.String(), `"issuance_state":"issued"`) || ca.finalizes != 1 {
					t.Fatalf("HTTP receipt %s %d", path, r.Code)
				}
			}
			f.mode.Store("revoked")
			if _, err = s.LookupIssuance(context.Background(), input); err != nil {
				t.Fatal("lost historical receipt", err)
			}
			changed := input
			changed.NodeRevision++
			if _, err = s.LookupIssuance(context.Background(), changed); !errors.Is(err, ErrExecutionConflict) {
				t.Fatal("changed intent accepted", err)
			}
		})
	}
}
