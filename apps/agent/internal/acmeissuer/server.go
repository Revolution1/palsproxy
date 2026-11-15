package acmeissuer

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"
)

// Handler is an internal operator endpoint, not a member or machine API. Use a
// dedicated secret and authenticated HTTPS termination before exposing it.
func Handler(secret string, store *AccountStore) http.Handler {
	return HandlerWithTrust(secret, store, nil)
}

// HandlerWithTrust enables issuance only with explicit operator trust roots.
// Clone freezes the configuration for this server lifetime.
func HandlerWithTrust(secret string, store *AccountStore, roots *x509.CertPool) http.Handler {
	if roots != nil {
		roots = roots.Clone()
	}
	expected := sha256.Sum256([]byte(secret))
	slots := make(chan struct{}, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		fail := func(status int, code string) {
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(map[string]string{"error": code})
		}
		header := r.Header.Get("Authorization")
		hash := sha256.Sum256([]byte(strings.TrimPrefix(header, "Bearer ")))
		if len(secret) < 32 || !strings.HasPrefix(header, "Bearer ") || subtle.ConstantTimeCompare(hash[:], expected[:]) != 1 {
			fail(401, "authentication_required")
			return
		}
		if r.Method != "POST" || (r.URL.Path != "/v1/orders/create" && r.URL.Path != "/v1/orders/lookup" && r.URL.Path != "/v1/orders/dns" && r.URL.Path != "/v1/orders/dns-visibility" && r.URL.Path != "/v1/orders/challenge-accept" && r.URL.Path != "/v1/orders/challenge-lookup" && r.URL.Path != "/v1/orders/authorization" && r.URL.Path != "/v1/orders/issue" && r.URL.Path != "/v1/orders/issue-lookup" && r.URL.Path != "/v1/orders/issue-recover") || r.URL.RawQuery != "" {
			fail(404, "not_found")
			return
		}
		media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || media != "application/json" {
			fail(400, "invalid_input")
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			w.Header().Set("Retry-After", "5")
			fail(429, "issuer_busy")
			return
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
		decoder.DisallowUnknownFields()
		var input CreateClaim
		var challenge ChallengeClaim
		var target any = &input
		isChallenge := r.URL.Path == "/v1/orders/challenge-accept" || r.URL.Path == "/v1/orders/challenge-lookup"
		if isChallenge {
			target = &challenge
		}
		if decoder.Decode(target) != nil || decoder.Decode(new(any)) != io.EOF {
			fail(400, "invalid_input")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		var receipt any
		if (r.URL.Path == "/v1/orders/issue" || r.URL.Path == "/v1/orders/issue-recover") && roots == nil {
			fail(503, "issuer_trust_not_configured")
			return
		}
		if r.URL.Path == "/v1/orders/issue" {
			receipt, err = store.ExecuteIssuance(ctx, input, roots)
		} else if r.URL.Path == "/v1/orders/issue-recover" {
			receipt, err = store.RecoverIssuance(ctx, input, roots)
		} else if r.URL.Path == "/v1/orders/issue-lookup" {
			receipt, err = store.LookupIssuance(ctx, input)
		} else if r.URL.Path == "/v1/orders/challenge-accept" {
			receipt, err = store.ExecuteChallenge(ctx, challenge)
		} else if r.URL.Path == "/v1/orders/challenge-lookup" {
			receipt, err = store.LookupChallenge(ctx, challenge)
		} else if r.URL.Path == "/v1/orders/create" {
			receipt, err = store.ExecuteCreate(ctx, input)
		} else if r.URL.Path == "/v1/orders/authorization" {
			receipt, err = store.ObserveOrderAuthorization(ctx, input)
		} else if r.URL.Path == "/v1/orders/dns-visibility" {
			receipt, err = store.ReadOrderDNSVisibility(ctx, input)
		} else if r.URL.Path == "/v1/orders/dns" {
			receipt, err = store.ReadOrderDNS(ctx, input)
		} else {
			receipt, err = store.LookupOrder(ctx, input)
		}
		if err != nil {
			switch {
			case errors.Is(err, ErrInput):
				fail(400, "invalid_input")
			case errors.Is(err, ErrExecutionMissing):
				fail(404, "claim_not_found")
			case errors.Is(err, ErrExecutionConflict), errors.Is(err, ErrAccountState):
				fail(409, "claim_conflict")
			case errors.Is(err, ErrExecutionFull):
				fail(503, "issuer_storage_full")
			default:
				fail(503, "issuer_unavailable")
			}
			return
		}
		json.NewEncoder(w).Encode(receipt)
	})
}
