package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"palsproxy/agent/internal/acmeissuer"
)

func accountArgs(dir, id string) []string {
	return []string{"--state-dir", dir, "--panel-origin", "https://panel.invalid", "--issuer-id", id}
}
func TestIssuerAccountLocalInitializationAndRead(t *testing.T) {
	dir, id := t.TempDir(), uuid.NewString()
	os.Chmod(dir, 0700)
	args := accountArgs(dir, id)
	for _, action := range []string{"status", "terms", "recover"} {
		if err := issuerAccountCommand(context.Background(), append([]string{action}, args...), io.Discard); err == nil {
			t.Fatalf("%s created a missing account", action)
		}
		entries, _ := os.ReadDir(dir)
		if len(entries) != 0 {
			t.Fatal("inspection created state")
		}
	}
	var initial bytes.Buffer
	if err := issuerAccountCommand(context.Background(), append([]string{"init"}, args...), &initial); err != nil {
		t.Fatal(err)
	}
	var snapshot acmeissuer.AccountSnapshot
	if json.Unmarshal(initial.Bytes(), &snapshot) != nil || snapshot.State != "prepared" || len(snapshot.KeySHA256) != 64 || snapshot.AccountURL != "" {
		t.Fatal("invalid public initialization result")
	}
	path := filepath.Join(dir, "issuer-account.db")
	before, _ := os.ReadFile(path)
	var read bytes.Buffer
	if err := issuerAccountCommand(context.Background(), append([]string{"status"}, args...), &read); err != nil {
		t.Fatal(err)
	}
	after, _ := os.ReadFile(path)
	if read.String() != initial.String() || !bytes.Equal(before, after) {
		t.Fatal("status changed private state")
	}
	if err := issuerAccountCommand(context.Background(), append([]string{"init"}, accountArgs(dir, uuid.NewString())...), io.Discard); err == nil {
		t.Fatal("rebound existing account")
	}
	var retry bytes.Buffer
	if err := issuerAccountCommand(context.Background(), append([]string{"init"}, args...), &retry); err != nil || retry.String() != initial.String() {
		t.Fatal("init replaced existing key")
	}
	if strings.Contains(read.String(), "PRIVATE") || strings.Contains(read.String(), "pkcs8") {
		t.Fatal("key leaked")
	}
}

func TestIssuerAccountRejectsEmptyStoreWithoutRepair(t *testing.T) {
	for _, action := range []string{"init", "status", "recover"} {
		t.Run(action, func(t *testing.T) {
			dir := t.TempDir()
			os.Chmod(dir, 0700)
			path := filepath.Join(dir, "issuer-account.db")
			os.WriteFile(path, nil, 0600)
			if err := issuerAccountCommand(context.Background(), append([]string{action}, accountArgs(dir, uuid.NewString())...), io.Discard); err == nil {
				t.Fatal("empty private store was repaired")
			}
			data, _ := os.ReadFile(path)
			if len(data) != 0 {
				t.Fatal("empty store changed")
			}
		})
	}
}

type accountStub struct {
	calls  []string
	closed bool
	err    error
	terms  string
}

func (s *accountStub) Snapshot() (acmeissuer.AccountSnapshot, error) {
	s.calls = append(s.calls, "status")
	return acmeissuer.AccountSnapshot{State: "prepared"}, s.err
}
func (s *accountStub) deadline(ctx context.Context) {
	if limit, ok := ctx.Deadline(); !ok || time.Until(limit) > 30*time.Second {
		panic("missing bounded deadline")
	}
}
func (s *accountStub) Terms(ctx context.Context) (string, error) {
	s.deadline(ctx)
	s.calls = append(s.calls, "terms")
	return "https://ca.invalid/terms", s.err
}
func (s *accountStub) RegisterOnce(ctx context.Context, terms string) (acmeissuer.AccountSnapshot, error) {
	s.deadline(ctx)
	s.calls = append(s.calls, "register")
	s.terms = terms
	return acmeissuer.AccountSnapshot{State: "registered"}, s.err
}
func (s *accountStub) Recover(ctx context.Context) (acmeissuer.AccountSnapshot, error) {
	s.deadline(ctx)
	s.calls = append(s.calls, "recover")
	return acmeissuer.AccountSnapshot{State: "registered"}, s.err
}
func (s *accountStub) Close() error { s.closed = true; return nil }
func TestIssuerAccountActionsConsentAndSanitizedErrors(t *testing.T) {
	for _, action := range []string{"init", "status", "terms", "register", "recover"} {
		t.Run(action, func(t *testing.T) {
			stub := &accountStub{}
			opened := 0
			open := func(dir, panel, id, environment string, create bool) (issuerAccount, error) {
				opened++
				if create != (action == "init") {
					t.Fatal("wrong create mode")
				}
				return stub, nil
			}
			args := append([]string{action}, accountArgs("private", uuid.NewString())...)
			if action == "register" {
				if runIssuerAccount(context.Background(), args, io.Discard, open) == nil || opened != 0 {
					t.Fatal("register without explicit terms")
				}
				args = append(args, "--accept-terms-url", "https://ca.invalid/terms")
			}
			var out bytes.Buffer
			if err := runIssuerAccount(context.Background(), args, &out, open); err != nil {
				t.Fatal(err)
			}
			if len(stub.calls) != 1 || !stub.closed {
				t.Fatal("duplicate action or leaked handle")
			}
			if action == "register" && stub.terms != "https://ca.invalid/terms" {
				t.Fatal("lost consent binding")
			}
			stub.err = errors.New("private upstream credential marker")
			err := runIssuerAccount(context.Background(), args, io.Discard, open)
			if err == nil || strings.Contains(err.Error(), "credential marker") {
				t.Fatal("raw error escaped")
			}
		})
	}
}
func TestIssuerAccountInvalidArgsHaveNoEffects(t *testing.T) {
	args := accountArgs("private", uuid.NewString())
	open := func(string, string, string, string, bool) (issuerAccount, error) {
		t.Fatal("opened store for invalid input")
		return nil, nil
	}
	for _, input := range [][]string{
		append(append([]string{"status"}, args...), "--accept-terms-url", "https://ca.invalid/terms"),
		append(append([]string{"init"}, args...), "--directory-url", "https://arbitrary.invalid"),
		append(append([]string{"status"}, args...), "unexpected"),
		{"unknown"},
	} {
		if runIssuerAccount(context.Background(), input, io.Discard, open) == nil {
			t.Fatal("invalid args accepted")
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if !errors.Is(runIssuerAccount(ctx, append([]string{"init"}, args...), io.Discard, open), context.Canceled) {
		t.Fatal("ignored cancellation")
	}
	if err := runIssuerAccount(context.Background(), []string{"--help"}, io.Discard, open); err != nil {
		t.Fatal(err)
	}
}

func TestIssuerAccountProductionRequiresExplicitSelectionAndTerms(t *testing.T) {
	for _, environment := range []string{"staging", "production"} {
		t.Run(environment, func(t *testing.T) {
			opened := 0
			stub := &accountStub{}
			open := func(dir, panel, id, selected string, create bool) (issuerAccount, error) {
				opened++
				if selected != environment || create {
					t.Fatal("wrong account environment or implicit initialization")
				}
				return stub, nil
			}
			args := accountArgs("private", uuid.NewString())
			if environment == "production" {
				args = append(args, "--environment", "production")
			}
			var output bytes.Buffer
			if err := runIssuerAccount(context.Background(), append([]string{"terms"}, args...), &output, open); err != nil {
				t.Fatal(err)
			}
			var response struct {
				Directory string `json:"directory_url"`
			}
			if err := json.Unmarshal(output.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			expected, _ := acmeissuer.DirectoryForEnvironment(environment)
			if response.Directory != expected {
				t.Fatal("terms presented for wrong environment")
			}
			opened = 0
			if runIssuerAccount(context.Background(), append([]string{"register"}, args...), io.Discard, open) == nil || opened != 0 {
				t.Fatal("registered without selected CA terms acceptance")
			}
		})
	}
	args := append(accountArgs("private", uuid.NewString()), "--environment", "https://arbitrary.invalid")
	if runIssuerAccount(context.Background(), append([]string{"init"}, args...), io.Discard, func(string, string, string, string, bool) (issuerAccount, error) {
		t.Fatal("opened unsupported environment")
		return nil, nil
	}) == nil {
		t.Fatal("accepted arbitrary CA")
	}
}
