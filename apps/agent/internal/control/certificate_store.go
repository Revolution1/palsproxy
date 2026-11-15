package control

import (
	"crypto/x509"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

type CertificateFiles struct{ Certificate, PrivateKey, CA string }
type CertificateMaterial struct {
	Certificate, PrivateKey []byte
	Roots                   *x509.CertPool
	Metadata                CertificateMetadata
}
type CertificateStore struct {
	root    *os.Root
	entries map[string]CertificateFiles
}

// OpenCertificateStore accepts only operator-owned mappings. Panel input can
// choose an existing alias, never a path. Relative rotation symlinks must stay
// inside root. This directory must not be writable by untrusted processes.
func OpenCertificateStore(directory string, entries map[string]CertificateFiles) (*CertificateStore, error) {
	info, err := os.Lstat(directory)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 || len(entries) > 100 {
		return nil, errors.New("certificate directory must be private")
	}
	copyEntries := make(map[string]CertificateFiles, len(entries))
	for name, files := range entries {
		if !regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`).MatchString(name) {
			return nil, errors.New("invalid certificate alias")
		}
		for _, path := range []string{files.Certificate, files.PrivateKey} {
			if !filepath.IsLocal(path) || len(path) > 512 {
				return nil, errors.New("certificate path must be relative")
			}
		}
		if files.CA != "" && (!filepath.IsLocal(files.CA) || len(files.CA) > 512) {
			return nil, errors.New("CA path must be relative")
		}
		copyEntries[name] = files
	}
	root, err := os.OpenRoot(directory)
	if err != nil {
		return nil, errors.New("unable to open certificate directory")
	}
	return &CertificateStore{root, copyEntries}, nil
}

func (s *CertificateStore) Close() error { return s.root.Close() }

func (s *CertificateStore) read(path string, limit int64, private bool) ([]byte, error) {
	info, err := s.root.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("certificate input must be a regular file inside its directory")
	}
	file, err := s.root.Open(path)
	if err != nil {
		return nil, errors.New("unable to open certificate input")
	}
	defer file.Close()
	info, err = file.Stat()
	if err != nil || !info.Mode().IsRegular() || (private && info.Mode().Perm()&0077 != 0) || info.Size() > limit {
		return nil, errors.New("invalid certificate input permissions or size")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || len(data) == 0 || int64(len(data)) > limit {
		return nil, errors.New("invalid certificate input")
	}
	return data, nil
}

func (s *CertificateStore) Resolve(alias, serverName string) (CertificateMaterial, error) {
	return s.ResolveRetaining(alias, serverName, nil)
}

// ResolveRetaining may keep validated in-memory material while an external
// manager replaces its files. Current trust roots and validity are always checked;
// no cached trust decision or disk copy of the old private key is reused.
func (s *CertificateStore) ResolveRetaining(alias, serverName string, previous *CertificateMaterial) (CertificateMaterial, error) {
	files, ok := s.entries[alias]
	if !ok {
		return CertificateMaterial{}, errors.New("certificate alias is not configured locally")
	}
	var roots *x509.CertPool
	if files.CA != "" {
		ca, err := s.read(files.CA, 1024*1024, false)
		if err != nil {
			return CertificateMaterial{}, err
		}
		roots = x509.NewCertPool()
		if !roots.AppendCertsFromPEM(ca) {
			return CertificateMaterial{}, errors.New("invalid local CA bundle")
		}
	}
	validate := func(cert, key []byte, retained bool) (CertificateMaterial, error) {
		pair, err := ValidateCertificate(cert, key, serverName, roots, time.Now())
		if err != nil {
			return CertificateMaterial{}, err
		}
		metadata, err := certificateMetadata(pair, serverName, roots != nil)
		if err != nil {
			return CertificateMaterial{}, err
		}
		if retained {
			metadata.ReloadState = "retained_previous"
		} else {
			metadata.ReloadState = "loaded"
		}
		return CertificateMaterial{Certificate: cert, PrivateKey: key, Roots: roots, Metadata: metadata}, nil
	}
	cert, certErr := s.read(files.Certificate, 1024*1024, false)
	key, keyErr := s.read(files.PrivateKey, 64*1024, true)
	if certErr == nil && keyErr == nil {
		if material, err := validate(cert, key, false); err == nil {
			return material, nil
		}
	}
	if previous != nil {
		if material, err := validate(previous.Certificate, previous.PrivateKey, true); err == nil {
			return material, nil
		}
	}
	return CertificateMaterial{}, errors.New("no currently valid certificate material is available")
}
