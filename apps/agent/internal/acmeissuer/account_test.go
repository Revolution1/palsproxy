package acmeissuer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
)

type accountFixture struct {
	server        *httptest.Server
	registrations atomic.Int32
	lookups       atomic.Int32
	nonce         atomic.Int32
	mode          atomic.Value
	orderHandler  http.HandlerFunc
	dnsHandler    http.HandlerFunc
}

func accountServer(t *testing.T, mode string) *accountFixture {
	t.Helper()
	f := &accountFixture{}
	f.mode.Store(mode)
	f.server = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Replay-Nonce", base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("nonce-%d", f.nonce.Add(1)))))
		base := f.server.URL
		if r.URL.Path == "/directory" {
			terms := base + "/terms/v1"
			if f.mode.Load().(string) == "new-terms" {
				terms = base + "/terms/v2"
			}
			json.NewEncoder(w).Encode(map[string]any{"newNonce": base + "/nonce", "newAccount": base + "/account", "newOrder": base + "/new-order", "meta": map[string]string{"termsOfService": terms}})
			return
		}
		if r.URL.Path == "/nonce" {
			w.WriteHeader(204)
			return
		}
		if f.dnsHandler != nil && (r.URL.Path == "/order/1" || r.URL.Path == "/authz/1" || r.URL.Path == "/challenge/1") {
			f.dnsHandler(w, r)
			return
		}
		if f.orderHandler != nil && r.URL.Path == "/new-order" {
			f.orderHandler(w, r)
			return
		}
		if r.URL.Path != "/account" || r.Method != "POST" {
			t.Errorf("unexpected account request %s", r.URL.Path)
			w.WriteHeader(400)
			return
		}
		var jws struct{ Protected, Payload, Signature string }
		if json.NewDecoder(r.Body).Decode(&jws) != nil || jws.Signature == "" {
			t.Error("missing JWS")
		}
		protected, _ := base64.RawURLEncoding.DecodeString(jws.Protected)
		var header map[string]any
		json.Unmarshal(protected, &header)
		if header["jwk"] == nil || header["kid"] != nil || header["url"] != base+"/account" {
			t.Errorf("account lookup/registration must bind public key: %s", protected)
		}
		raw, _ := base64.RawURLEncoding.DecodeString(jws.Payload)
		var body map[string]any
		json.Unmarshal(raw, &body)
		mode := f.mode.Load().(string)
		lookup := body["onlyReturnExisting"] == true
		if lookup {
			f.lookups.Add(1)
		} else {
			f.registrations.Add(1)
			if body["termsOfServiceAgreed"] != true {
				t.Error("terms not accepted")
			}
			if mode == "lost" {
				conn, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Error(err)
				} else {
					conn.Close()
				}
				return
			}
			if mode == "failure" {
				w.WriteHeader(503)
				fmt.Fprint(w, `{"detail":"private failure"}`)
				return
			}
		}
		if lookup && mode == "missing" {
			w.WriteHeader(400)
			fmt.Fprint(w, `{"type":"urn:ietf:params:acme:error:accountDoesNotExist"}`)
			return
		}
		account := base + "/acct/1"
		status := "valid"
		if mode == "foreign" {
			account = "https://foreign.invalid/acct/1"
		}
		if mode == "changed" {
			account = base + "/acct/2"
		}
		if mode == "revoked" {
			status = "revoked"
		}
		w.Header().Set("Location", account)
		if !lookup && mode != "exists" {
			w.WriteHeader(201)
		}
		json.NewEncoder(w).Encode(map[string]string{"status": status})
	}))
	t.Cleanup(f.server.Close)
	return f
}
func accountDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	return dir
}
func openTestAccount(t *testing.T, f *accountFixture, dir, id string) *AccountStore {
	t.Helper()
	s, err := openAccountStore(dir, "https://panel.invalid", id, f.server.URL+"/directory", f.server.Client().Transport)
	if err != nil {
		t.Fatal(err)
	}
	return s
}
func TestAccountPersistsKeyAndRecoversLostRegistration(t *testing.T) {
	f := accountServer(t, "lost")
	dir, id := accountDir(t), uuid.NewString()
	s := openTestAccount(t, f, dir, id)
	initial, err := s.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if initial.State != "prepared" || len(initial.KeySHA256) != 64 {
		t.Fatal("bad initial state")
	}
	if _, err = s.RegisterOnce(context.Background(), f.server.URL+"/old-terms"); !errors.Is(err, ErrTerms) {
		t.Fatal("accepted wrong terms")
	}
	if f.registrations.Load() != 0 {
		t.Fatal("terms mismatch caused registration")
	}
	_, err = s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1")
	if !errors.Is(err, ErrAccountUnknown) || f.registrations.Load() != 1 {
		t.Fatalf("lost reply: %v", err)
	}
	pending, _ := s.Snapshot()
	if pending.State != "submitted" || pending.KeySHA256 != initial.KeySHA256 {
		t.Fatal("did not retain key/claim")
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s = openTestAccount(t, f, dir, id)
	defer s.Close()
	if _, err = s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1"); !errors.Is(err, ErrAccountState) {
		t.Fatal("repeated registration")
	}
	recovered, err := s.Recover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if recovered.State != "registered" || recovered.KeySHA256 != initial.KeySHA256 || f.registrations.Load() != 1 {
		t.Fatal("recovery replaced account")
	}
	public, _ := json.Marshal(recovered)
	if strings.Contains(string(public), "PRIVATE") || strings.Contains(string(public), "pkcs8") {
		t.Fatal("private material in projection")
	}
	if _, err = s.BoundOrders(context.Background(), recovered.AccountURL, strings.Repeat("b", 64)); !errors.Is(err, ErrAccountState) {
		t.Fatal("accepted wrong fingerprint")
	}
	if _, err = s.BoundOrders(context.Background(), recovered.AccountURL, recovered.KeySHA256); err != nil {
		t.Fatal(err)
	}
	f.mode.Store("revoked")
	if _, err = s.BoundOrders(context.Background(), recovered.AccountURL, recovered.KeySHA256); err == nil {
		t.Fatal("revoked account still produces orders")
	}
}
func TestAccountUnknownFailuresNeverGenerateAnotherKey(t *testing.T) {
	for _, mode := range []string{"failure", "foreign", "revoked"} {
		t.Run(mode, func(t *testing.T) {
			f := accountServer(t, mode)
			s := openTestAccount(t, f, accountDir(t), uuid.NewString())
			defer s.Close()
			before, _ := s.Snapshot()
			_, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1")
			if !errors.Is(err, ErrAccountUnknown) || f.registrations.Load() != 1 {
				t.Fatalf("unexpected failure %v", err)
			}
			f.mode.Store("missing")
			if _, err = s.Recover(context.Background()); !errors.Is(err, ErrAccountMissing) {
				t.Fatal(err)
			}
			after, _ := s.Snapshot()
			if after.KeySHA256 != before.KeySHA256 || after.State != "submitted" {
				t.Fatal("unknown account reset")
			}
		})
	}
}
func TestAccountSuccessAndExistingAccountAreBound(t *testing.T) {
	for _, mode := range []string{"", "exists"} {
		t.Run(mode, func(t *testing.T) {
			f := accountServer(t, mode)
			s := openTestAccount(t, f, accountDir(t), uuid.NewString())
			defer s.Close()
			registered, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1")
			if err != nil {
				t.Fatal(err)
			}
			f.mode.Store("changed")
			if _, err = s.Recover(context.Background()); !errors.Is(err, ErrAccountState) {
				t.Fatal("replaced account identity")
			}
			unchanged, _ := s.Snapshot()
			if unchanged.AccountURL != registered.AccountURL {
				t.Fatal("changed binding")
			}
		})
	}
}
func TestAccountStorePrivacyBindingAndCorruption(t *testing.T) {
	f := accountServer(t, "")
	dir, id := accountDir(t), uuid.NewString()
	s := openTestAccount(t, f, dir, id)
	s.Close()
	for _, field := range []string{"panel", "issuer", "directory"} {
		panel, issuer, directory := "https://panel.invalid", id, f.server.URL+"/directory"
		switch field {
		case "panel":
			panel = "https://other.invalid"
		case "issuer":
			issuer = uuid.NewString()
		case "directory":
			directory = f.server.URL + "/other-directory"
		}
		if bad, err := openAccountStore(dir, panel, issuer, directory, f.server.Client().Transport); err == nil {
			bad.Close()
			t.Fatalf("accepted foreign %s", field)
		}
	}
	path := filepath.Join(dir, "issuer-account.db")
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("non-private database")
	}
	db, err := bolt.Open(path, 0600, nil)
	if err != nil {
		t.Fatal(err)
	}
	db.Update(func(tx *bolt.Tx) error {
		return tx.Bucket(accountBucket).Put([]byte("record"), []byte("broken private key"))
	})
	db.Close()
	if bad, err := openAccountStore(dir, "https://panel.invalid", id, f.server.URL+"/directory", f.server.Client().Transport); err == nil {
		bad.Close()
		t.Fatal("regenerated corrupted key")
	}
	other := accountDir(t)
	os.Symlink(path, filepath.Join(other, "issuer-account.db"))
	if bad, err := openAccountStore(other, "https://panel.invalid", id, f.server.URL+"/directory", f.server.Client().Transport); err == nil {
		bad.Close()
		t.Fatal("followed secret symlink")
	}
	os.Chmod(other, 0755)
	if bad, err := OpenAccountStore(other, "https://panel.invalid", id); err == nil {
		bad.Close()
		t.Fatal("accepted public directory")
	}
}

func TestAccountTermsRefreshAfterRejectedAttempt(t *testing.T) {
	f := accountServer(t, "")
	s := openTestAccount(t, f, accountDir(t), uuid.NewString())
	defer s.Close()
	if _, err := s.RegisterOnce(context.Background(), f.server.URL+"/old"); !errors.Is(err, ErrTerms) {
		t.Fatal(err)
	}
	f.mode.Store("new-terms")
	if _, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1"); !errors.Is(err, ErrTerms) {
		t.Fatal("used cached terms")
	}
	if f.registrations.Load() != 0 {
		t.Fatal("registered before current consent")
	}
	if _, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v2"); err != nil {
		t.Fatal(err)
	}
}

func TestAccountEnvironmentIsolation(t *testing.T) {
	panel, id := "https://panel.invalid", "11111111-1111-4111-8111-111111111111"
	stagingDir, productionDir := t.TempDir(), t.TempDir()
	os.Chmod(stagingDir, 0700)
	os.Chmod(productionDir, 0700)
	staging, err := OpenAccountStore(stagingDir, panel, id)
	if err != nil {
		t.Fatal(err)
	}
	before, err := staging.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	staging.Close()
	for _, create := range []bool{false, true} {
		wrong, err := accountStoreForEnvironment(stagingDir, panel, id, "production", create)
		if err == nil {
			wrong.Close()
			t.Fatal("reused staging state in production")
		}
	}
	reopened, err := LoadAccountStore(stagingDir, panel, id)
	if err != nil {
		t.Fatal(err)
	}
	after, err := reopened.Snapshot()
	reopened.Close()
	if err != nil || before != after {
		t.Fatal("failed environment switch changed retained account")
	}
	production, err := OpenAccountStoreForEnvironment(productionDir, panel, id, "production")
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := production.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.KeySHA256 == before.KeySHA256 || snapshot.State != "prepared" || snapshot.AccountURL != "" {
		t.Fatal("production did not initialize an independent unregistered identity")
	}
	if production.client.client.DirectoryURL != ProductionDirectory {
		t.Fatal("wrong production directory")
	}
	production.Close()
	wrong, err := LoadAccountStore(productionDir, panel, id)
	if err == nil {
		wrong.Close()
		t.Fatal("default staging loader accepted production state")
	}
}

func TestUnknownAccountEnvironmentDoesNotCreateState(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	for _, env := range []string{"", "Production", "https://attacker.invalid/directory"} {
		s, err := OpenAccountStoreForEnvironment(dir, "https://panel.invalid", "11111111-1111-4111-8111-111111111111", env)
		if err == nil {
			s.Close()
			t.Fatal("accepted unsupported environment")
		}
	}
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 0 {
		t.Fatal("invalid environment created account state")
	}
}
