package acmeissuer

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/certrequest"
)

func testIntent() certrequest.Intent {
	return certrequest.Intent{RequestID: "00000000-0000-4000-8000-000000000001", MachineID: "00000000-0000-4000-8000-000000000002", NodeID: "00000000-0000-4000-8000-000000000003", NodeRevision: 1, ServerName: "node.example.invalid"}
}

type fixture struct {
	orders           *Orders
	server           *httptest.Server
	creates          atomic.Int32
	reads            atomic.Int32
	nonce            atomic.Int32
	mode             string
	challengeHandler func(http.ResponseWriter, *http.Request, string)
}

func setup(t *testing.T, mode string) *fixture {
	t.Helper()
	f := &fixture{mode: mode}
	f.server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Replay-Nonce", base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("nonce-%d", f.nonce.Add(1)))))
		w.Header().Set("Content-Type", "application/json")
		base := f.server.URL
		if r.URL.Path == "/directory" {
			newOrder := base + "/new-order"
			if mode == "foreign-directory" {
				newOrder = "https://foreign.invalid/new-order"
			}
			json.NewEncoder(w).Encode(map[string]string{"newNonce": base + "/nonce", "newAccount": base + "/account", "newOrder": newOrder})
			return
		}
		if r.URL.Path == "/nonce" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != "POST" {
			t.Error("expected signed POST")
			w.WriteHeader(400)
			return
		}
		var jws struct {
			Protected string `json:"protected"`
			Payload   string `json:"payload"`
			Signature string `json:"signature"`
		}
		if json.NewDecoder(r.Body).Decode(&jws) != nil || jws.Signature == "" {
			t.Error("missing JWS")
			w.WriteHeader(400)
			return
		}
		protected, _ := base64.RawURLEncoding.DecodeString(jws.Protected)
		var header map[string]any
		json.Unmarshal(protected, &header)
		if header["kid"] != base+"/account/1" || header["url"] != base+r.URL.Path || header["alg"] != "ES256" {
			t.Errorf("unexpected signed binding %s", protected)
		}
		if f.challengeHandler != nil && (r.URL.Path == "/authz/1" || r.URL.Path == "/challenge/1") {
			f.challengeHandler(w, r, jws.Payload)
			return
		}
		if r.URL.Path == "/new-order" {
			f.creates.Add(1)
			payload, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
			var request struct{ Identifiers []acme.AuthzID }
			json.Unmarshal(payload, &request)
			if len(request.Identifiers) != 1 || request.Identifiers[0].Value != testIntent().ServerName {
				t.Errorf("incorrect create payload %s", payload)
			}
			switch mode {
			case "failure":
				w.WriteHeader(503)
				fmt.Fprint(w, `{"detail":"private upstream text"}`)
				return
			case "bad-nonce":
				w.WriteHeader(400)
				fmt.Fprint(w, `{"type":"urn:ietf:params:acme:error:badNonce"}`)
				return
			case "lost":
				conn, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Error(err)
				} else {
					conn.Close()
				}
				return
			case "redirect":
				w.Header().Set("Location", base+"/unexpected")
				w.WriteHeader(307)
				return
			case "oversized":
				w.WriteHeader(201)
				fmt.Fprint(w, strings.Repeat(" ", 1024*1024+1))
				return
			}
			w.Header().Set("Location", base+"/order/1")
			w.WriteHeader(201)
		} else if r.URL.Path == "/order/1" {
			f.reads.Add(1)
			if jws.Payload != "" {
				t.Error("read is not POST-as-GET")
			}
		} else {
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(400)
			return
		}
		name := testIntent().ServerName
		if mode == "wrong-name" {
			name = "other.example.invalid"
		}
		finalize := base + "/finalize/1"
		if mode == "foreign-finalize" {
			finalize = "https://foreign.invalid/finalize/1"
		}
		identifiers := []map[string]string{{"type": "dns", "value": name}}
		if mode == "extra-name" {
			identifiers = append(identifiers, map[string]string{"type": "dns", "value": "extra.example.invalid"})
		}
		order := map[string]any{"status": "pending", "identifiers": identifiers, "authorizations": []string{base + "/authz/1"}, "finalize": finalize}
		if f.mode == "order-invalid" {
			order["status"] = "invalid"
		}
		if f.mode == "order-expired" {
			order["expires"] = time.Now().Add(-time.Minute)
		}
		json.NewEncoder(w).Encode(order)
	}))
	t.Cleanup(f.server.Close)
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	f.orders, err = newOrders(f.server.URL+"/directory", key, f.server.URL+"/account/1", f.server.Client().Transport)
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func TestCreateAndRecoverBoundOrder(t *testing.T) {
	f := setup(t, "")
	order, err := f.orders.CreateOnce(context.Background(), testIntent())
	if err != nil {
		t.Fatal(err)
	}
	// The response may omit Location on reads; retain the persisted identity.
	got, err := f.orders.Read(context.Background(), testIntent(), order.URI)
	if err != nil || got.URI != order.URI || f.creates.Load() != 1 || f.reads.Load() != 1 {
		t.Fatalf("read failed: %v", err)
	}
}
func TestCreateNeverRetriesAmbiguousOutcome(t *testing.T) {
	for _, mode := range []string{"failure", "bad-nonce", "lost", "redirect", "oversized", "wrong-name", "extra-name", "foreign-finalize"} {
		t.Run(mode, func(t *testing.T) {
			f := setup(t, mode)
			_, err := f.orders.CreateOnce(context.Background(), testIntent())
			if !errors.Is(err, ErrCreateUnknown) || f.creates.Load() != 1 {
				t.Fatalf("create count=%d error=%v", f.creates.Load(), err)
			}
		})
	}
}
func TestReadNeverCreatesOrAcceptsWrongIdentity(t *testing.T) {
	for _, mode := range []string{"wrong-name", "extra-name", "foreign-finalize"} {
		t.Run(mode, func(t *testing.T) {
			f := setup(t, mode)
			_, err := f.orders.Read(context.Background(), testIntent(), f.server.URL+"/order/1")
			if !errors.Is(err, ErrOrder) || f.creates.Load() != 0 || f.reads.Load() != 1 {
				t.Fatalf("unsafe read: %v", err)
			}
		})
	}
}
func TestRejectsForeignEndpointsAndInvalidInput(t *testing.T) {
	f := setup(t, "foreign-directory")
	_, err := f.orders.CreateOnce(context.Background(), testIntent())
	if !errors.Is(err, ErrCreateUnknown) || f.creates.Load() != 0 {
		t.Fatalf("foreign directory: %v", err)
	}
	for _, u := range []string{"https://foreign.invalid/order/1", f.server.URL + "/order/1?secret=x", f.server.URL + "/order/1#fragment"} {
		if _, err = f.orders.Read(context.Background(), testIntent(), u); !errors.Is(err, ErrInput) {
			t.Fatalf("accepted endpoint %s", u)
		}
	}
	invalid := testIntent()
	invalid.ServerName = "*.example.invalid"
	if _, err = f.orders.CreateOnce(context.Background(), invalid); !errors.Is(err, ErrInput) {
		t.Fatal("accepted wildcard")
	}
	if f.reads.Load() != 0 || f.creates.Load() != 0 {
		t.Fatal("invalid input caused network mutation")
	}
}
