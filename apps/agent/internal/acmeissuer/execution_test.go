package acmeissuer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/certrequest"
)

func executionFixture(t *testing.T, lost bool) (*accountFixture, *AccountStore, CreateClaim, *atomic.Int32, string, string) {
	t.Helper()
	f := accountServer(t, "")
	created := &atomic.Int32{}
	f.orderHandler = func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" {
			t.Error("newOrder must POST")
		}
		var jws struct{ Protected, Payload, Signature string }
		json.NewDecoder(r.Body).Decode(&jws)
		protected, _ := base64.RawURLEncoding.DecodeString(jws.Protected)
		var header map[string]any
		json.Unmarshal(protected, &header)
		if header["kid"] != f.server.URL+"/acct/1" || header["url"] != f.server.URL+"/new-order" || jws.Signature == "" {
			t.Error("incorrect order account binding")
		}
		raw, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
		var payload struct {
			Identifiers []struct{ Type, Value string }
		}
		json.Unmarshal(raw, &payload)
		if len(payload.Identifiers) != 1 || payload.Identifiers[0].Value != testIntent().ServerName {
			t.Error("wrong requested identifier")
		}
		created.Add(1)
		if lost {
			conn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				t.Error(err)
			} else {
				conn.Close()
			}
			return
		}
		w.Header().Set("Location", f.server.URL+"/order/1")
		w.WriteHeader(201)
		json.NewEncoder(w).Encode(map[string]any{"status": "pending", "identifiers": []map[string]string{{"type": "dns", "value": testIntent().ServerName}}, "authorizations": []string{f.server.URL + "/authz/1"}, "finalize": f.server.URL + "/finalize/1"})
	}
	dir, id := accountDir(t), uuid.NewString()
	s := openTestAccount(t, f, dir, id)
	account, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1")
	if err != nil {
		t.Fatal(err)
	}
	localDir := t.TempDir()
	os.Chmod(localDir, 0700)
	requests, err := certrequest.Open(localDir, "https://panel.invalid", testIntent().MachineID)
	if err != nil {
		t.Fatal(err)
	}
	public, err := requests.Prepare(testIntent())
	requests.Close()
	if err != nil {
		t.Fatal(err)
	}
	return f, s, CreateClaim{IssuerID: id, IssuerOrigin: "https://issuer.example.invalid", Public: public, ClaimID: uuid.NewString(), AccountURL: account.AccountURL, AccountKeySHA256: account.KeySHA256}, created, dir, id
}
func TestExecutionConcurrencyAndRestartNeverRepeatCreate(t *testing.T) {
	f, s, input, created, dir, id := executionFixture(t, false)
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			receipt, err := s.ExecuteCreate(context.Background(), input)
			if err != nil || receipt.State != "order_known" {
				t.Errorf("execution %v %s", err, receipt.State)
			}
		}()
	}
	wg.Wait()
	if created.Load() != 1 {
		t.Fatal("repeated concurrent newOrder")
	}
	s.Close()
	s = openTestAccount(t, f, dir, id)
	defer s.Close()
	receipt, err := s.LookupOrder(context.Background(), input)
	if err != nil || receipt.OrderURL != f.server.URL+"/order/1" {
		t.Fatal("lost durable order")
	}
	f.mode.Store("revoked")
	if _, err = s.ExecuteCreate(context.Background(), input); err != nil || created.Load() != 1 {
		t.Fatal("replay created after revocation")
	}
	other := input
	other.ClaimID = uuid.NewString()
	if _, err = s.ExecuteCreate(context.Background(), other); !errors.Is(err, ErrExecutionConflict) {
		t.Fatal("new claim duplicated same task")
	}
}
func TestExecutionUnknownSurvivesRestart(t *testing.T) {
	f, s, input, created, dir, id := executionFixture(t, true)
	receipt, err := s.ExecuteCreate(context.Background(), input)
	if err != nil || receipt.State != "submitted" || receipt.OrderURL != "" {
		t.Fatalf("lost CA reply: %v", err)
	}
	s.Close()
	s = openTestAccount(t, f, dir, id)
	defer s.Close()
	after, err := s.ExecuteCreate(context.Background(), input)
	if err != nil || after != receipt || created.Load() != 1 {
		t.Fatal("unknown outcome resubmitted")
	}
}
func postClaim(client *http.Client, url, secret string, input any) (*http.Response, error) {
	raw, _ := json.Marshal(input)
	r, _ := http.NewRequest("POST", url, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Authorization", "Bearer "+secret)
	return client.Do(r)
}
func TestExecutionHTTPRecoversLostControlResponse(t *testing.T) {
	_, s, input, created, _, _ := executionFixture(t, false)
	defer s.Close()
	secret := strings.Repeat("x", 40)
	handler := Handler(secret, s)
	var dropped atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/orders/create" && !dropped.Swap(true) {
			recorder := httptest.NewRecorder()
			handler.ServeHTTP(recorder, r)
			if recorder.Code != 200 {
				t.Errorf("unexpected execution status %d", recorder.Code)
			}
			conn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				t.Error(err)
			} else {
				conn.Close()
			}
			return
		}
		handler.ServeHTTP(w, r)
	}))
	defer server.Close()
	if response, err := postClaim(server.Client(), server.URL+"/v1/orders/create", secret, input); err == nil {
		response.Body.Close()
		t.Fatal("response was not lost")
	}
	response, err := postClaim(server.Client(), server.URL+"/v1/orders/lookup", secret, input)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var receipt OrderReceipt
	if json.NewDecoder(response.Body).Decode(&receipt) != nil || response.StatusCode != 200 || receipt.State != "order_known" || receipt.ClaimID != input.ClaimID || created.Load() != 1 {
		t.Fatal("failed original receipt recovery")
	}
	if response.Header.Get("Cache-Control") != "no-store" {
		t.Fatal("cacheable issuer result")
	}
}
func TestExecutionHTTPRejectsUntrustedOrChangedClaims(t *testing.T) {
	_, s, input, created, _, _ := executionFixture(t, false)
	defer s.Close()
	secret := strings.Repeat("x", 40)
	server := httptest.NewServer(Handler(secret, s))
	defer server.Close()
	for _, token := range []string{"", "pm_" + strings.Repeat("x", 64), strings.Repeat("y", 40)} {
		response, err := postClaim(server.Client(), server.URL+"/v1/orders/create", token, input)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()
		if response.StatusCode != 401 {
			t.Fatal("untrusted identity allowed")
		}
	}
	bad := input
	bad.SHA256 = strings.Repeat("0", 64)
	response, err := postClaim(server.Client(), server.URL+"/v1/orders/create", secret, bad)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 400 || created.Load() != 0 {
		t.Fatal("unverified CSR caused request")
	}
	raw, _ := json.Marshal(input)
	var extra map[string]any
	json.Unmarshal(raw, &extra)
	extra["unexpected"] = "private marker"
	response, err = postClaim(server.Client(), server.URL+"/v1/orders/create", secret, extra)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 400 || bytes.Contains(body, []byte("private marker")) {
		t.Fatal("extra fields or error echo")
	}
	wrong := input
	wrong.AccountKeySHA256 = strings.Repeat("b", 64)
	response, err = postClaim(server.Client(), server.URL+"/v1/orders/create", secret, wrong)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 409 || created.Load() != 0 {
		t.Fatal("wrong account caused request")
	}
}

func TestReadOnlyAccountPreflightFailureDoesNotConsumeOrderAttempt(t *testing.T) {
	f, s, input, created, _, _ := executionFixture(t, false)
	defer s.Close()
	f.mode.Store("missing")
	if _, err := s.ExecuteCreate(context.Background(), input); !errors.Is(err, ErrAccountMissing) {
		t.Fatal("unexpected preflight result", err)
	}
	if _, err := s.LookupOrder(context.Background(), input); !errors.Is(err, ErrExecutionMissing) {
		t.Fatal("read-only failure reserved order")
	}
	if created.Load() != 0 {
		t.Fatal("preflight created order")
	}
	f.mode.Store("")
	receipt, err := s.ExecuteCreate(context.Background(), input)
	if err != nil || receipt.State != "order_known" || created.Load() != 1 {
		t.Fatal("same claim could not recover preflight", err)
	}
}

func TestIssuerIdentityAndHistoricalReceiptBinding(t *testing.T) {
	f, s, input, created, dir, id := executionFixture(t, false)
	receipt, err := s.ExecuteCreate(context.Background(), input)
	if err != nil {
		t.Fatal(err)
	}
	for _, wrong := range []CreateClaim{func() CreateClaim { copy := input; copy.IssuerID = uuid.NewString(); return copy }(), func() CreateClaim { copy := input; copy.IssuerOrigin = "https://other.example.invalid"; return copy }()} {
		if _, err = s.ExecuteCreate(context.Background(), wrong); !errors.Is(err, ErrExecutionConflict) {
			t.Fatal("changed issuer accepted", err)
		}
	}
	// Recreate the previous version's serialized digest and receipt in place.
	legacy := input
	legacy.IssuerID = ""
	legacy.IssuerOrigin = ""
	raw, _ := json.Marshal(legacy)
	sum := sha256.Sum256(raw)
	old := receipt
	old.IssuerID = ""
	old.IssuerOrigin = ""
	data, _ := json.Marshal(executionRecord{hex.EncodeToString(sum[:]), old})
	if err = s.db.Update(func(tx *bolt.Tx) error { return tx.Bucket(executionBucket).Put([]byte("claim:"+input.ClaimID), data) }); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s = openTestAccount(t, f, dir, id)
	defer s.Close()
	restored, err := s.LookupOrder(context.Background(), input)
	if err != nil || restored != receipt {
		t.Fatal("historical receipt lost", err)
	}
	if _, err = s.ExecuteCreate(context.Background(), input); err != nil || created.Load() != 1 {
		t.Fatal("historical replay created a second order", err)
	}
}
