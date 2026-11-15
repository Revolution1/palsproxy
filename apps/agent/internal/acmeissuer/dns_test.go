package acmeissuer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/acme"
)

func dnsFixture(t *testing.T, mode string) (*fixture, *atomic.Int32) {
	t.Helper()
	f := setup(t, "")
	accepts := &atomic.Int32{}
	f.challengeHandler = func(w http.ResponseWriter, r *http.Request, payload string) {
		token := base64.RawURLEncoding.EncodeToString([]byte("a-unique-token-with-enough-entropy"))
		challenge := map[string]any{"type": "dns-01", "url": f.server.URL + "/challenge/1", "status": "pending", "token": token}
		if r.URL.Path == "/challenge/1" {
			accepts.Add(1)
			raw, _ := base64.RawURLEncoding.DecodeString(payload)
			if string(raw) != "{}" {
				t.Errorf("accept must send empty object: %s", raw)
			}
			switch mode {
			case "failure":
				w.WriteHeader(503)
				fmt.Fprint(w, `{"detail":"secret upstream error"}`)
				return
			case "lost":
				conn, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Error(err)
				} else {
					conn.Close()
				}
				return
			case "wrong-reply":
				challenge["token"] = "changed"
			}
			challenge["status"] = "processing"
			json.NewEncoder(w).Encode(challenge)
			return
		}
		if payload != "" {
			t.Error("authorization is not POST-as-GET")
		}
		name := testIntent().ServerName
		status := "pending"
		expiry := time.Now().Add(time.Hour)
		if mode == "wrong-name" {
			name = "other.example.invalid"
		}
		if mode == "expired" {
			expiry = time.Now().Add(-time.Hour)
		}
		if mode == "valid" || mode == "revoked" || mode == "invalid" || mode == "deactivated" || mode == "unknown-status" {
			status = mode
		}
		if mode == "expired-status" {
			status = "expired"
		}
		if mode == "foreign" {
			challenge["url"] = "https://foreign.invalid/challenge/1"
		}
		if mode == "short-token" {
			challenge["token"] = "a"
		}
		if mode == "wrong-type" {
			challenge["type"] = "http-01"
		}
		if mode == "processing" {
			challenge["status"] = "processing"
		}
		challenges := []any{challenge}
		if mode == "duplicate" {
			challenges = append(challenges, challenge)
		}
		json.NewEncoder(w).Encode(map[string]any{"status": status, "identifier": map[string]string{"type": "dns", "value": name}, "wildcard": mode == "wildcard", "expires": expiry, "challenges": challenges})
	}
	return f, accepts
}

func TestDNSProofAndSingleAcceptance(t *testing.T) {
	f, accepts := dnsFixture(t, "")
	proof, err := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
	if err != nil {
		t.Fatal(err)
	}
	value, _ := f.orders.client.DNS01ChallengeRecord(base64.RawURLEncoding.EncodeToString([]byte("a-unique-token-with-enough-entropy")))
	if proof.Name != "_acme-challenge."+testIntent().ServerName || proof.Value != value || accepts.Load() != 0 {
		t.Fatal("incorrect proof or unexpected mutation")
	}
	state, err := f.orders.AcceptDNSOnce(context.Background(), proof)
	if err != nil || state != acme.StatusProcessing || accepts.Load() != 1 || f.creates.Load() != 0 {
		t.Fatalf("accept failed %s %v", state, err)
	}
}
func TestDNSRejectsUnboundAuthorization(t *testing.T) {
	for _, mode := range []string{"wrong-name", "wildcard", "expired", "revoked", "foreign", "short-token", "wrong-type", "duplicate"} {
		t.Run(mode, func(t *testing.T) {
			f, accepts := dnsFixture(t, mode)
			_, err := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
			if !errors.Is(err, ErrAuthorization) || accepts.Load() != 0 || f.creates.Load() != 0 {
				t.Fatalf("invalid authorization: %v", err)
			}
		})
	}
}
func TestDNSAcceptanceDoesNotRetryUnknownOutcome(t *testing.T) {
	for _, mode := range []string{"failure", "lost", "wrong-reply"} {
		t.Run(mode, func(t *testing.T) {
			f, accepts := dnsFixture(t, mode)
			proof, err := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
			if err != nil {
				t.Fatal(err)
			}
			_, err = f.orders.AcceptDNSOnce(context.Background(), proof)
			if !errors.Is(err, ErrChallengeUnknown) || accepts.Load() != 1 {
				t.Fatalf("unexpected retry/outcome: %v", err)
			}
		})
	}
}
func TestDNSRechecksPersistedProof(t *testing.T) {
	f, accepts := dnsFixture(t, "")
	proof, err := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
	if err != nil {
		t.Fatal(err)
	}
	proof.Value = "old-account-or-token-value"
	_, err = f.orders.AcceptDNSOnce(context.Background(), proof)
	if !errors.Is(err, ErrChallengeChanged) || accepts.Load() != 0 {
		t.Fatalf("changed proof accepted: %v", err)
	}
}
func TestDNSAlreadyValidatedOrProcessingDoesNotResubmit(t *testing.T) {
	for _, mode := range []string{"valid", "processing"} {
		t.Run(mode, func(t *testing.T) {
			f, accepts := dnsFixture(t, mode)
			proof, err := f.orders.ReadDNS(context.Background(), testIntent(), f.server.URL+"/order/1")
			if err != nil {
				t.Fatal(err)
			}
			if mode == "valid" && (proof.Value != "" || proof.Name != "") {
				t.Fatal("reused authorization must not require TXT writes")
			}
			_, err = f.orders.AcceptDNSOnce(context.Background(), proof)
			if !errors.Is(err, ErrInput) || accepts.Load() != 0 {
				t.Fatalf("already processing/valid resubmitted: %v", err)
			}
		})
	}
}

func TestDNSRecordNameMustFitDNSLimit(t *testing.T) {
	f, accepts := dnsFixture(t, "")
	intent := testIntent()
	intent.ServerName = strings.Repeat("a", 63) + "." + strings.Repeat("b", 63) + "." + strings.Repeat("c", 63) + "." + strings.Repeat("d", 50)
	_, err := f.orders.ReadDNS(context.Background(), intent, f.server.URL+"/order/1")
	if !errors.Is(err, ErrInput) || f.reads.Load() != 0 || accepts.Load() != 0 {
		t.Fatalf("oversized TXT name accepted: %v", err)
	}
}
