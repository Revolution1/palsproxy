package acmeissuer

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

// ExportNative copies an existing registered account into a NEW private local
// file for Cloudflare Secret migration. It never exports through HTTP/stdout,
// registers another account, or changes the source store or accepted terms.
func (s *AccountStore) ExportNative(path string) (AccountSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fail := func() (AccountSnapshot, error) {
		return AccountSnapshot{}, errors.New("native account export failed; use a new file in a private directory")
	}
	if !filepath.IsAbs(path) {
		return fail()
	}
	info, err := os.Lstat(filepath.Dir(path))
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return fail()
	}
	r, key, err := s.record()
	if err != nil || r.State != "registered" {
		return fail()
	}
	snapshot, err := accountSnapshot(r, key)
	if err != nil {
		return fail()
	}
	coordinate := func(bytes []byte) string { return base64.RawURLEncoding.EncodeToString(bytes) }
	jwk := map[string]string{"kty": "EC", "crv": "P-256", "x": coordinate(key.X.FillBytes(make([]byte, 32))), "y": coordinate(key.Y.FillBytes(make([]byte, 32))), "d": coordinate(key.D.FillBytes(make([]byte, 32)))}
	data, err := json.Marshal(struct {
		Version int               `json:"version"`
		Account AccountSnapshot   `json:"account"`
		JWK     map[string]string `json:"account_jwk"`
	}{1, snapshot, jwk})
	if err != nil {
		return fail()
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return fail()
	}
	ok := false
	defer func() {
		file.Close()
		if !ok {
			os.Remove(path)
		}
	}()
	if _, err = file.Write(data); err != nil {
		return fail()
	}
	if err = file.Sync(); err != nil {
		return fail()
	}
	if err = file.Close(); err != nil {
		return fail()
	}
	ok = true
	return snapshot, nil
}
