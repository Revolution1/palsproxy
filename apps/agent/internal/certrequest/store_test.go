package certrequest

import (
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func fixture(t *testing.T) (string, Intent) {
	t.Helper()
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	return dir, Intent{uuid.NewString(), uuid.NewString(), uuid.NewString(), 1, "Node.Example.invalid"}
}
func TestRequestRetryAndBinding(t *testing.T) {
	dir, input := fixture(t)
	s, err := Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	first, err := s.Prepare(input)
	if err != nil {
		t.Fatal(err)
	}
	if first.ServerName != "node.example.invalid" || len(first.SHA256) != 64 {
		t.Fatal("request normalization missing")
	}
	block, rest := pem.Decode([]byte(first.CSR))
	if block == nil || block.Type != "CERTIFICATE REQUEST" || len(rest) != 0 {
		t.Fatal("invalid CSR PEM")
	}
	csr, err := x509.ParseCertificateRequest(block.Bytes)
	if err != nil || csr.CheckSignature() != nil || len(csr.DNSNames) != 1 || csr.DNSNames[0] != first.ServerName {
		t.Fatal("invalid signed request")
	}
	data, _ := json.Marshal(first)
	if strings.Contains(string(data), "PRIVATE") || strings.Contains(string(data), "key_pkcs8") {
		t.Fatal("private key escaped public projection")
	}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			next, err := s.Prepare(input)
			if err != nil || next != first {
				t.Errorf("concurrent retry changed request: %v", err)
			}
		}()
	}
	wg.Wait()
	for _, change := range []func(*Intent){func(v *Intent) { v.NodeID = uuid.NewString() }, func(v *Intent) { v.NodeRevision++ }, func(v *Intent) { v.ServerName = "other.example.invalid" }, func(v *Intent) { v.MachineID = uuid.NewString() }} {
		changed := input
		change(&changed)
		if _, err := s.Prepare(changed); err == nil {
			t.Fatal("reused request ID with changed intent")
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if other, err := Open(dir, "https://other.example.invalid", input.MachineID); err == nil {
		other.Close()
		t.Fatal("opened foreign panel state")
	}
	s, err = Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	next, err := s.Prepare(input)
	if err != nil || next != first {
		t.Fatal("restart changed request")
	}
	nextInput := input
	nextInput.RequestID = uuid.NewString()
	second, err := s.Prepare(nextInput)
	if err != nil || second.SHA256 == first.SHA256 {
		t.Fatal("separate request reused key")
	}
}
func TestInvalidIntentAndCorruption(t *testing.T) {
	dir, input := fixture(t)
	s, err := Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, name := range []string{"", "localhost", "*.example.invalid", "127.0.0.1", "[::1]", "node.example.invalid.", "a..invalid", "a_bad.invalid", "-bad.invalid", "node.invalid\nsecret"} {
		v := input
		v.ServerName = name
		if _, err := s.Prepare(v); err == nil {
			t.Fatalf("accepted invalid name %q", name)
		}
	}
	if _, err := s.Prepare(input); err != nil {
		t.Fatal(err)
	}
	if err := s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(requests)
		var r record
		if err := json.Unmarshal(b.Get([]byte(input.RequestID)), &r); err != nil {
			return err
		}
		r.Key = []byte("corrupt key")
		data, _ := json.Marshal(r)
		return b.Put([]byte(input.RequestID), data)
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Prepare(input); err == nil || strings.Contains(err.Error(), "corrupt key") {
		t.Fatal("corruption was replaced or disclosed")
	}
}
func TestPrivateStorage(t *testing.T) {
	dir, input := fixture(t)
	os.Chmod(dir, 0755)
	if s, err := Open(dir, "panel", input.MachineID); err == nil {
		s.Close()
		t.Fatal("accepted public directory")
	}
	os.Chmod(dir, 0700)
	outside := filepath.Join(t.TempDir(), "outside")
	os.WriteFile(outside, []byte("untouched"), 0600)
	if err := os.Symlink(outside, filepath.Join(dir, "certificate-requests.db")); err != nil {
		t.Fatal(err)
	}
	if s, err := Open(dir, "panel", input.MachineID); err == nil {
		s.Close()
		t.Fatal("followed database symlink")
	}
	data, _ := os.ReadFile(outside)
	if string(data) != "untouched" {
		t.Fatal("modified outside file")
	}
}

func TestBoundedStoreNeverEvictsRetryKeys(t *testing.T) {
	dir, input := fixture(t)
	s, err := Open(dir, "https://panel.example.invalid", input.MachineID)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	first, err := s.Prepare(input)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(filepath.Join(dir, "certificate-requests.db"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("database permissions are not private")
	}
	if err := s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket(requests)
		for range maxRequests - 1 {
			if err := b.Put([]byte(uuid.NewString()), []byte("fixture reserved record")); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	another := input
	another.RequestID = uuid.NewString()
	if _, err := s.Prepare(another); err == nil {
		t.Fatal("store exceeded its bound")
	}
	retry, err := s.Prepare(input)
	if err != nil || retry != first {
		t.Fatal("capacity evicted retry key")
	}
}
