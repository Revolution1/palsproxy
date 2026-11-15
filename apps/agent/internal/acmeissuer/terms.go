package acmeissuer

import (
	"context"
	"crypto/ecdsa"
	"net/url"
)

// Terms reads the current CA terms without registering or recording consent.
func (s *AccountStore) Terms(ctx context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, key, err := s.record()
	if err != nil {
		return "", err
	}
	return s.currentTerms(ctx, key)
}
func (s *AccountStore) currentTerms(ctx context.Context, key *ecdsa.PrivateKey) (string, error) {
	// Avoid reusing a directory cached before the operator inspected the terms.
	client, err := newClient(s.client.client.DirectoryURL, key, "", s.transport)
	if err != nil {
		return "", ErrAccountState
	}
	directory, err := client.client.Discover(ctx)
	if err != nil {
		return "", ErrUnavailable
	}
	terms := directory.Terms
	if len(terms) > 2048 {
		return "", ErrTerms
	}
	if terms != "" {
		u, err := url.Parse(terms)
		if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
			return "", ErrTerms
		}
	}
	s.client = client
	return terms, nil
}
