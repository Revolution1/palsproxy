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
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/miekg/dns"
)

type challengeFixture struct {
	f       *accountFixture
	store   *AccountStore
	input   ChallengeClaim
	accepts atomic.Int32
	missing atomic.Bool
	valid   atomic.Bool
	dir, id string
}

func newChallengeFixture(t *testing.T, lost bool) *challengeFixture {
	f, s, input, _, dir, id := executionFixture(t, false)
	if _, err := s.ExecuteCreate(context.Background(), input); err != nil {
		t.Fatal(err)
	}
	out := &challengeFixture{f: f, store: s, dir: dir, id: id}
	token := base64.RawURLEncoding.EncodeToString([]byte("original-challenge-token-with-entropy"))
	f.dnsHandler = func(w http.ResponseWriter, r *http.Request) {
		var jws struct{ Payload string }
		json.NewDecoder(r.Body).Decode(&jws)
		if r.URL.Path == "/order/1" {
			w.Header().Set("Location", f.server.URL+"/order/1")
			json.NewEncoder(w).Encode(map[string]any{"status": "pending", "identifiers": []map[string]string{{"type": "dns", "value": input.ServerName}}, "authorizations": []string{f.server.URL + "/authz/1"}, "finalize": f.server.URL + "/finalize/1"})
			return
		}
		challenge := map[string]string{"type": "dns-01", "url": f.server.URL + "/challenge/1", "status": "pending", "token": token}
		if r.URL.Path == "/challenge/1" {
			out.accepts.Add(1)
			payload, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
			if string(payload) != "{}" {
				t.Error("accept payload changed")
			}
			if lost {
				conn, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Error(err)
				} else {
					conn.Close()
				}
				return
			}
			challenge["status"] = "processing"
			json.NewEncoder(w).Encode(challenge)
			return
		}
		if jws.Payload != "" {
			t.Error("authorization read must be POST-as-GET")
		}
		state := "pending"
		if out.valid.Load() {
			state = "valid"
		}
		json.NewEncoder(w).Encode(map[string]any{"status": state, "identifier": map[string]string{"type": "dns", "value": input.ServerName}, "challenges": []any{challenge}})
	}
	original, err := s.ReadOrderDNS(context.Background(), input)
	if err != nil {
		t.Fatal(err)
	}
	out.input = ChallengeClaim{CreateClaim: input, Proof: original.Proof}
	s.publicDNS = newPublicTXTResolver(dnsRoundTripFunc(func(r *http.Request) (*http.Response, error) {
		q := readDNSQuestion(t, r)
		m := new(dns.Msg)
		m.SetReply(q)
		if !out.missing.Load() {
			m.Answer = []dns.RR{&dns.TXT{Hdr: dns.RR_Header{Name: q.Question[0].Name, Rrtype: dns.TypeTXT, Class: dns.ClassINET, Ttl: 60}, Txt: []string{original.Proof.Value}}}
		}
		return dnsResponse(m), nil
	}))
	return out
}
func TestChallengeConcurrentSubmissionAndRestartNeverRepeatAccept(t *testing.T) {
	for _, lost := range []bool{false, true} {
		t.Run(map[bool]string{false: "accepted", true: "lost"}[lost], func(t *testing.T) {
			x := newChallengeFixture(t, lost)
			want := "processing"
			if lost {
				want = "submitted"
			}
			var wg sync.WaitGroup
			for range 4 {
				wg.Add(1)
				go func() {
					defer wg.Done()
					r, e := x.store.ExecuteChallenge(context.Background(), x.input)
					if e != nil || r.AcceptanceState != want {
						t.Errorf("receipt %+v %v", r, e)
					}
				}()
			}
			wg.Wait()
			if x.accepts.Load() != 1 {
				t.Fatal("duplicate acceptance")
			}
			x.store.Close()
			x.store = openTestAccount(t, x.f, x.dir, x.id)
			defer x.store.Close()
			x.f.mode.Store("revoked")
			for range 2 {
				r, e := x.store.ExecuteChallenge(context.Background(), x.input)
				if e != nil || r.AcceptanceState != want {
					t.Fatal("lost original receipt", e)
				}
			}
			r, e := x.store.LookupChallenge(context.Background(), x.input)
			if e != nil || r.AcceptanceState != want || x.accepts.Load() != 1 {
				t.Fatal("lookup changed outcome", e)
			}
			bad := x.input
			bad.Proof.ChallengeURL = x.f.server.URL + "/challenge/2"
			if _, e = x.store.ExecuteChallenge(context.Background(), bad); !errors.Is(e, ErrExecutionConflict) {
				t.Fatal("changed challenge accepted", e)
			}
		})
	}
}
func TestChallengeWaitsForVisibilityAndSkipsAlreadyValidAuthorization(t *testing.T) {
	x := newChallengeFixture(t, false)
	defer x.store.Close()
	x.missing.Store(true)
	if _, e := x.store.ExecuteChallenge(context.Background(), x.input); !errors.Is(e, ErrUnavailable) {
		t.Fatal("missing TXT submitted", e)
	}
	if _, e := x.store.LookupChallenge(context.Background(), x.input); !errors.Is(e, ErrExecutionMissing) {
		t.Fatal("preflight consumed attempt", e)
	}
	x.valid.Store(true)
	r, e := x.store.ExecuteChallenge(context.Background(), x.input)
	if e != nil || r.AcceptanceState != "valid" || x.accepts.Load() != 0 {
		t.Fatal("valid authorization reaccepted", r, e)
	}
}
func TestChallengeHTTPReceiptAndCurrentVisibilityGate(t *testing.T) {
	x := newChallengeFixture(t, false)
	defer x.store.Close()
	secret := strings.Repeat("issuer-test-", 4)
	call := func(path string) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(x.input)
		req := httptest.NewRequest("POST", path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+secret)
		w := httptest.NewRecorder()
		Handler(secret, x.store).ServeHTTP(w, req)
		return w
	}
	first := call("/v1/orders/challenge-accept")
	if first.Code != 200 {
		t.Fatal(first.Code, first.Body.String())
	}
	second := call("/v1/orders/challenge-lookup")
	if second.Code != 200 || second.Body.String() != first.Body.String() || x.accepts.Load() != 1 {
		t.Fatal("HTTP receipt mismatch")
	}
	now := time.Now()
	for _, v := range []TXTVisibility{{State: "visible", ObservedAt: now.Unix(), TTL: 0}, {State: "visible", ObservedAt: now.Unix() - 60, TTL: 120}, {State: "visible", ObservedAt: now.Unix() + 1, TTL: 60}, {State: "visible", ObservedAt: now.Unix() - 2, TTL: 2}, {State: "missing", ObservedAt: now.Unix(), TTL: 60}} {
		if freshTXTVisibility(v, now) {
			t.Fatal("stale or invalid observation accepted", v)
		}
	}
	f, accepts := dnsFixture(t, "")
	proof, e := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
	if e != nil {
		t.Fatal(e)
	}
	if _, e = f.orders.acceptDNSOnce(context.Background(), proof, func() error { return ErrUnavailable }); !errors.Is(e, ErrUnavailable) || accepts.Load() != 0 {
		t.Fatal("final freshness guard ignored")
	}
}
