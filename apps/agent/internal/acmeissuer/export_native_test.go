package acmeissuer

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestNativeExportRetainsRegisteredIdentityAndNeverOverwrites(t *testing.T) {
	f := accountServer(t, "success")
	dir := accountDir(t)
	s := openTestAccount(t, f, dir, uuid.NewString())
	defer s.Close()
	path := filepath.Join(dir, "native.json")
	if _, err := s.ExportNative(path); err == nil {
		t.Fatal("unregistered account exported")
	}
	registered, err := s.RegisterOnce(context.Background(), f.server.URL+"/terms/v1")
	if err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(filepath.Join(dir, "issuer-account.db"))
	result, err := s.ExportNative(path)
	if err != nil || result != registered {
		t.Fatal("export changed public identity", err)
	}
	after, _ := os.ReadFile(filepath.Join(dir, "issuer-account.db"))
	if !bytes.Equal(before, after) {
		t.Fatal("export mutated account database")
	}
	info, _ := os.Stat(path)
	if info.Mode().Perm() != 0600 {
		t.Fatal("export is not private")
	}
	data, _ := os.ReadFile(path)
	var out struct {
		Account AccountSnapshot   `json:"account"`
		JWK     map[string]string `json:"account_jwk"`
	}
	if json.Unmarshal(data, &out) != nil || out.Account != registered {
		t.Fatal("export did not retain accepted terms and account")
	}
	_, key, _ := s.record()
	for name, expected := range map[string][]byte{"x": key.X.FillBytes(make([]byte, 32)), "y": key.Y.FillBytes(make([]byte, 32)), "d": key.D.FillBytes(make([]byte, 32))} {
		actual, err := base64.RawURLEncoding.DecodeString(out.JWK[name])
		if err != nil || !bytes.Equal(actual, expected) {
			t.Fatal("invalid JWK coordinate")
		}
	}
	if _, err := s.ExportNative(path); err == nil {
		t.Fatal("overwrote existing export")
	}
	symlink := filepath.Join(dir, "link.json")
	if err := os.Symlink(path, symlink); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ExportNative(symlink); err == nil {
		t.Fatal("followed export symlink")
	}
	if _, err := s.ExportNative("relative.json"); err == nil {
		t.Fatal("accepted relative export")
	}
	if f.registrations.Load() != 1 {
		t.Fatal("export registered another account")
	}
}
