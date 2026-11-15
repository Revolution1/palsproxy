package acmeissuer

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"errors"

	bolt "go.etcd.io/bbolt"
)

var issuanceBucket = []byte("issuer-certificates-v1")

type IssuanceReceipt struct {
	OrderReceipt
	IssuanceState string       `json:"issuance_state"`
	Certificate   *IssuedChain `json:"certificate,omitempty"`
}
type issuanceRecord struct {
	InputHash string
	Receipt   IssuanceReceipt
}

func (s *AccountStore) issuanceInput(ctx context.Context, input CreateClaim) (string, OrderReceipt, error) {
	hash, err := input.validate()
	if err != nil {
		return "", OrderReceipt{}, err
	}
	order, err := s.LookupOrder(ctx, input)
	if err != nil {
		return "", OrderReceipt{}, err
	}
	if order.State != "order_known" {
		return "", OrderReceipt{}, ErrExecutionConflict
	}
	return hash, order, nil
}
func (s *AccountStore) issuance(tx *bolt.Tx, input CreateClaim, hash string, order OrderReceipt) (IssuanceReceipt, error) {
	b := tx.Bucket(issuanceBucket)
	if b == nil {
		return IssuanceReceipt{}, ErrExecutionMissing
	}
	raw := b.Get([]byte(input.ClaimID))
	if raw == nil {
		return IssuanceReceipt{}, ErrExecutionMissing
	}
	var stored issuanceRecord
	if len(raw) > 2*1024*1024 || json.Unmarshal(raw, &stored) != nil || stored.InputHash != hash || stored.Receipt.OrderReceipt != order {
		return IssuanceReceipt{}, ErrExecutionConflict
	}
	r := stored.Receipt
	if r.IssuanceState == "submitted" && r.Certificate == nil {
		return r, nil
	}
	if r.IssuanceState != "issued" || r.Certificate == nil || r.Certificate.Intent != input.Intent || r.Certificate.CSRHash != input.SHA256 || r.Certificate.OrderURL != order.OrderURL {
		return IssuanceReceipt{}, ErrExecutionConflict
	}
	return r, nil
}

// LookupIssuance reports immutable historical evidence, not current deployment
// or certificate validity. It does not access CA services or create new work.
func (s *AccountStore) LookupIssuance(ctx context.Context, input CreateClaim) (IssuanceReceipt, error) {
	hash, order, err := s.issuanceInput(ctx, input)
	if err != nil {
		return IssuanceReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var receipt IssuanceReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var e error; receipt, e = s.issuance(tx, input, hash, order); return e })
	return receipt, err
}

// ExecuteIssuance persists the original intent immediately before finalize.
// Replays (including after restart or a lost response) never resubmit the CSR.
func (s *AccountStore) ExecuteIssuance(ctx context.Context, input CreateClaim, roots *x509.CertPool) (IssuanceReceipt, error) {
	hash, order, err := s.issuanceInput(ctx, input)
	if err != nil {
		return IssuanceReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var receipt IssuanceReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var e error; receipt, e = s.issuance(tx, input, hash, order); return e })
	if err == nil {
		return receipt, nil
	}
	if !errors.Is(err, ErrExecutionMissing) {
		return IssuanceReceipt{}, err
	}
	orders, err := s.boundOrders(ctx, input.AccountURL, input.AccountKeySHA256)
	if err != nil {
		return IssuanceReceipt{}, err
	}
	receipt = IssuanceReceipt{OrderReceipt: order, IssuanceState: "submitted"}
	claimed := false
	cert, err := orders.FinalizeOnce(ctx, input.Public, order.OrderURL, roots, func() error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		e := s.db.Update(func(tx *bolt.Tx) error {
			b, e := tx.CreateBucketIfNotExists(issuanceBucket)
			if e != nil {
				return e
			}
			if b.Get([]byte(input.ClaimID)) != nil {
				return ErrExecutionConflict
			}
			if b.Stats().KeyN >= maxExecutions {
				return ErrExecutionFull
			}
			raw, e := json.Marshal(issuanceRecord{hash, receipt})
			if e != nil {
				return e
			}
			return b.Put([]byte(input.ClaimID), raw)
		})
		claimed = e == nil
		return e
	})
	if err != nil {
		if claimed {
			return receipt, nil
		}
		return IssuanceReceipt{}, err
	}
	return s.saveIssuance(input, hash, order, receipt, cert)
}

// RecoverIssuance only fetches from the retained order. A not-yet-issued order
// or unavailable CA leaves the submitted receipt intact; it never calls finalize.
func (s *AccountStore) RecoverIssuance(ctx context.Context, input CreateClaim, roots *x509.CertPool) (IssuanceReceipt, error) {
	hash, order, err := s.issuanceInput(ctx, input)
	if err != nil {
		return IssuanceReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var receipt IssuanceReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var e error; receipt, e = s.issuance(tx, input, hash, order); return e })
	if err != nil {
		return IssuanceReceipt{}, err
	}
	if receipt.IssuanceState == "issued" {
		return receipt, nil
	}
	orders, err := s.boundOrders(ctx, input.AccountURL, input.AccountKeySHA256)
	if err != nil {
		return receipt, err
	}
	cert, err := orders.FetchIssued(ctx, input.Public, order.OrderURL, roots)
	if err != nil {
		return receipt, err
	}
	return s.saveIssuance(input, hash, order, receipt, cert)
}
func (s *AccountStore) saveIssuance(input CreateClaim, hash string, order OrderReceipt, prior IssuanceReceipt, cert IssuedChain) (IssuanceReceipt, error) {
	next := prior
	next.IssuanceState = "issued"
	next.Certificate = &cert
	err := s.db.Update(func(tx *bolt.Tx) error {
		old, e := s.issuance(tx, input, hash, order)
		if e != nil {
			return e
		}
		if old.IssuanceState != "submitted" {
			return ErrExecutionConflict
		}
		raw, e := json.Marshal(issuanceRecord{hash, next})
		if e != nil {
			return e
		}
		return tx.Bucket(issuanceBucket).Put([]byte(input.ClaimID), raw)
	})
	if err != nil {
		return prior, err
	}
	return next, nil
}
