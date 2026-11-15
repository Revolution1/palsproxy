package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/acmeissuer"
)

func TestIssuerRejectsUnsafeListenersAndUnregisteredAccount(t *testing.T) {
	dir, id := t.TempDir(), uuid.NewString()
	os.Chmod(dir, 0700)
	args := accountArgs(dir, id)
	t.Setenv("PALSPROXY_ISSUER_TOKEN", strings.Repeat("x", 40))
	for _, listen := range []string{"0.0.0.0:9791", "localhost:9791", "192.0.2.1:9791"} {
		if issuerCommand(context.Background(), append(append([]string{}, args...), "--listen", listen), io.Discard) == nil {
			t.Fatal("accepted nonliteral or remote listener")
		}
	}
	if issuerCommand(context.Background(), args, io.Discard) == nil {
		t.Fatal("initialized absent account")
	}
	files, _ := os.ReadDir(dir)
	if len(files) != 0 {
		t.Fatal("server startup created keys")
	}
	s, err := acmeissuer.OpenAccountStore(dir, "https://panel.invalid", id)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if issuerCommand(context.Background(), append(append([]string{}, args...), "--listen", "127.0.0.1:0"), io.Discard) == nil {
		t.Fatal("started before account registration")
	}
}

type issuerStarted chan string

func (c issuerStarted) Write(data []byte) (int, error) { c <- string(data); return len(data), nil }
func TestIssuerServesAuthenticatedEndpointAndClosesStore(t *testing.T) {
	for _, environment := range []string{"staging", "production"} {
		t.Run(environment, func(t *testing.T) {
			dir, id := t.TempDir(), uuid.NewString()
			os.Chmod(dir, 0700)
			s, err := acmeissuer.OpenAccountStoreForEnvironment(dir, "https://panel.invalid", id, environment)
			if err != nil {
				t.Fatal(err)
			}
			s.Close()
			// Synthetic registered-account fixture only. No real CA registration occurs.
			db, err := bolt.Open(filepath.Join(dir, "issuer-account.db"), 0600, nil)
			if err != nil {
				t.Fatal(err)
			}
			err = db.Update(func(tx *bolt.Tx) error {
				b := tx.Bucket([]byte("issuer-account-v1"))
				var record map[string]any
				if err := json.Unmarshal(b.Get([]byte("record")), &record); err != nil {
					return err
				}
				record["State"] = "registered"
				directory, _ := acmeissuer.DirectoryForEnvironment(environment)
				record["AccountURL"] = strings.TrimSuffix(directory, "/directory") + "/acme/acct/test"
				data, err := json.Marshal(record)
				if err != nil {
					return err
				}
				return b.Put([]byte("record"), data)
			})
			db.Close()
			if err != nil {
				t.Fatal(err)
			}
			t.Setenv("PALSPROXY_ISSUER_TOKEN", strings.Repeat("x", 40))
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			ready := make(issuerStarted, 1)
			done := make(chan error, 1)
			go func() {
				done <- issuerCommand(ctx, append(accountArgs(dir, id), "--environment", environment, "--listen", "127.0.0.1:0"), ready)
			}()
			var message string
			select {
			case message = <-ready:
			case err := <-done:
				t.Fatalf("server exited: %v", err)
			case <-time.After(5 * time.Second):
				t.Fatal("server did not start")
			}
			address := strings.TrimSpace(strings.TrimPrefix(message, "PalsProxy "+environment+" issuer listening on "))
			client := &http.Client{Timeout: time.Second}
			request, _ := http.NewRequest("POST", "http://"+address+"/v1/orders/create", strings.NewReader("{}"))
			request.Header.Set("Content-Type", "application/json")
			response, err := client.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			response.Body.Close()
			if response.StatusCode != 401 {
				t.Fatal("unauthenticated request accepted")
			}
			request, _ = http.NewRequest("POST", "http://"+address+"/v1/orders/create", strings.NewReader("{}"))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Authorization", "Bearer "+strings.Repeat("x", 40))
			response, err = client.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			response.Body.Close()
			if response.StatusCode != 400 {
				t.Fatal("invalid claim accepted")
			}
			cancel()
			select {
			case err = <-done:
				if err != nil {
					t.Fatal(err)
				}
			case <-time.After(7 * time.Second):
				t.Fatal("server did not stop")
			}
			s, err = acmeissuer.LoadAccountStoreForEnvironment(dir, "https://panel.invalid", id, environment)
			if err != nil {
				t.Fatal("shutdown retained database lock")
			}
			s.Close()
		})
	}
}

func TestIssuerRejectsInvalidTrustBeforeAccountOrListener(t *testing.T) {
	dir, id := t.TempDir(), uuid.NewString()
	t.Setenv("PALSPROXY_ISSUER_TOKEN", strings.Repeat("x", 40))
	bad := filepath.Join(t.TempDir(), "roots.pem")
	if err := os.WriteFile(bad, []byte("not a certificate"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{bad, bad + "-missing", t.TempDir()} {
		err := issuerCommand(context.Background(), append(accountArgs(dir, id), "--certificate-ca-file", path, "--listen", "127.0.0.1:0"), io.Discard)
		if err == nil || !strings.Contains(err.Error(), "trust") {
			t.Fatalf("invalid roots were not rejected: %v", err)
		}
	}
	files, _ := os.ReadDir(dir)
	if len(files) != 0 {
		t.Fatal("invalid trust created account state")
	}
}

func TestProductionIssuerRejectsStagingStateAndCustomTrust(t *testing.T) {
	dir, id := t.TempDir(), uuid.NewString()
	os.Chmod(dir, 0700)
	s, err := acmeissuer.OpenAccountStore(dir, "https://panel.invalid", id)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	t.Setenv("PALSPROXY_ISSUER_TOKEN", strings.Repeat("x", 40))
	args := append(accountArgs(dir, id), "--environment", "production", "--listen", "127.0.0.1:0")
	if err := issuerCommand(context.Background(), args, io.Discard); err == nil || !strings.Contains(err.Error(), "load") {
		t.Fatalf("accepted staging account: %v", err)
	}
	args = append(args, "--certificate-ca-file", "/not/read.pem")
	if err := issuerCommand(context.Background(), args, io.Discard); err == nil || !strings.Contains(err.Error(), "custom trust") {
		t.Fatalf("accepted custom production roots: %v", err)
	}
}
