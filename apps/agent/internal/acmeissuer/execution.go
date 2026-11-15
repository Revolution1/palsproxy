package acmeissuer

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"strings"

	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/certrequest"
)

var (
	ErrExecutionConflict = errors.New("issuer claim does not match retained intent")
	ErrExecutionMissing  = errors.New("issuer claim not found")
	ErrExecutionFull     = errors.New("issuer claim store is full")
)
var executionBucket = []byte("issuer-orders-v1")

const maxExecutions = 1024

type CreateClaim struct {
	IssuerID     string `json:"issuer_id,omitempty"`
	IssuerOrigin string `json:"issuer_origin,omitempty"`
	certrequest.Public
	ClaimID          string `json:"claim_id"`
	AccountURL       string `json:"account_url"`
	AccountKeySHA256 string `json:"account_key_sha256"`
}
type OrderReceipt struct {
	IssuerID         string `json:"issuer_id"`
	IssuerOrigin     string `json:"issuer_origin"`
	ClaimID          string `json:"claim_id"`
	RequestID        string `json:"request_id"`
	CSRHash          string `json:"csr_sha256"`
	AccountURL       string `json:"account_url"`
	AccountKeySHA256 string `json:"account_key_sha256"`
	State            string `json:"state"`
	OrderURL         string `json:"order_url,omitempty"`
}
type executionRecord struct {
	InputHash string
	Receipt   OrderReceipt
}

func (input CreateClaim) validate() (string, error) {
	issuer, issuerErr := uuid.Parse(input.IssuerID)
	origin, originErr := url.Parse(input.IssuerOrigin)
	if issuerErr != nil || issuer == uuid.Nil || issuer.String() != input.IssuerID || originErr != nil || len(input.IssuerOrigin) > 512 || origin.Scheme != "https" || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.ForceQuery || origin.Fragment != "" {
		return "", ErrInput
	}
	id, err := uuid.Parse(input.ClaimID)
	if err != nil || id == uuid.Nil || id.String() != input.ClaimID || certrequest.ValidatePublic(input.Public) != nil || len(input.AccountURL) > 2048 || len(input.AccountKeySHA256) != 64 {
		return "", ErrInput
	}
	fingerprint, err := hex.DecodeString(input.AccountKeySHA256)
	if err != nil || hex.EncodeToString(fingerprint) != input.AccountKeySHA256 {
		return "", ErrInput
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return "", ErrInput
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), nil
}
func (input CreateClaim) receipt() OrderReceipt {
	return OrderReceipt{IssuerID: input.IssuerID, IssuerOrigin: input.IssuerOrigin, ClaimID: input.ClaimID, RequestID: input.RequestID, CSRHash: input.SHA256, AccountURL: input.AccountURL, AccountKeySHA256: input.AccountKeySHA256, State: "submitted"}
}
func (s *AccountStore) execution(tx *bolt.Tx, input CreateClaim, hash string) (OrderReceipt, error) {
	b := tx.Bucket(executionBucket)
	if b == nil {
		return OrderReceipt{}, ErrExecutionMissing
	}
	data := b.Get([]byte("claim:" + input.ClaimID))
	if data == nil {
		return OrderReceipt{}, ErrExecutionMissing
	}
	var stored executionRecord
	if len(data) > 8192 || json.Unmarshal(data, &stored) != nil {
		return OrderReceipt{}, ErrExecutionConflict
	}
	if stored.InputHash != hash {
		// Older executor records are readable only for the original payload and
		// this store's bound issuer identity; never recreate or reset a record.
		legacy := input
		legacy.IssuerID = ""
		legacy.IssuerOrigin = ""
		raw, _ := json.Marshal(legacy)
		sum := sha256.Sum256(raw)
		if stored.InputHash != hex.EncodeToString(sum[:]) || stored.Receipt.IssuerID != "" || stored.Receipt.IssuerOrigin != "" {
			return OrderReceipt{}, ErrExecutionConflict
		}
		stored.Receipt.IssuerID = input.IssuerID
		stored.Receipt.IssuerOrigin = input.IssuerOrigin
	}
	expected := stored.Receipt
	expected.State = "submitted"
	expected.OrderURL = ""
	if expected != input.receipt() || (stored.Receipt.State != "submitted" && stored.Receipt.State != "order_known") || (stored.Receipt.State == "submitted" && stored.Receipt.OrderURL != "") || (stored.Receipt.State == "order_known" && !s.client.allowed(stored.Receipt.OrderURL)) {
		return OrderReceipt{}, ErrExecutionConflict
	}
	return stored.Receipt, nil
}

// LookupOrder reads durable evidence only, including after account revocation.
// It never contacts the CA or grants permission for further issuance.
func (s *AccountStore) LookupOrder(ctx context.Context, input CreateClaim) (OrderReceipt, error) {
	hash, err := input.validate()
	if err != nil {
		return OrderReceipt{}, err
	}
	if parts := strings.Split(s.binding, "\n"); len(parts) != 3 || parts[1] != input.IssuerID {
		return OrderReceipt{}, ErrExecutionConflict
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil {
		return OrderReceipt{}, ctx.Err()
	}
	var receipt OrderReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var err error; receipt, err = s.execution(tx, input, hash); return err })
	return receipt, err
}

// ExecuteCreate retains a once-only claim BEFORE the external newOrder mutation. An exact replay
// returns the durable receipt; submitted remains unknown and is never resent.
func (s *AccountStore) ExecuteCreate(ctx context.Context, input CreateClaim) (OrderReceipt, error) {
	hash, err := input.validate()
	if err != nil {
		return OrderReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil {
		return OrderReceipt{}, ctx.Err()
	}
	receipt := input.receipt()
	fresh := false
	reserve := func(tx *bolt.Tx, write bool) error {
		fresh = false
		existing, err := s.execution(tx, input, hash)
		if err == nil {
			receipt = existing
			return nil
		}
		if !errors.Is(err, ErrExecutionMissing) {
			return err
		}
		// Check local account pins without network effects before reserving a claim.
		if tx.Bucket(accountBucket) == nil {
			return ErrAccountState
		}
		r, key, err := decodeAccount(tx.Bucket(accountBucket).Get([]byte("record")), s.binding)
		if err != nil {
			return err
		}
		account, err := accountSnapshot(r, key)
		if err != nil || account.State != "registered" || account.AccountURL != input.AccountURL || account.KeySHA256 != input.AccountKeySHA256 {
			return ErrAccountState
		}
		b := tx.Bucket(executionBucket)
		if b != nil && b.Get([]byte("request:"+input.RequestID)) != nil {
			return ErrExecutionConflict
		}
		if b != nil && b.Stats().KeyN >= maxExecutions*2 {
			return ErrExecutionFull
		}
		if !write {
			fresh = true
			return nil
		}
		b, err = tx.CreateBucketIfNotExists(executionBucket)
		if err != nil {
			return err
		}
		data, err := json.Marshal(executionRecord{hash, receipt})
		if err != nil {
			return err
		}
		if err = b.Put([]byte("claim:"+input.ClaimID), data); err != nil {
			return err
		}
		if err = b.Put([]byte("request:"+input.RequestID), []byte(input.ClaimID)); err != nil {
			return err
		}
		fresh = true
		return nil
	}
	err = s.db.View(func(tx *bolt.Tx) error { return reserve(tx, false) })
	if err != nil {
		return OrderReceipt{}, err
	}
	if !fresh {
		return receipt, nil
	}
	orders, err := s.boundOrders(ctx, input.AccountURL, input.AccountKeySHA256)
	if err != nil {
		return OrderReceipt{}, err
	}
	if ctx.Err() != nil {
		return OrderReceipt{}, ctx.Err()
	}
	err = s.db.Update(func(tx *bolt.Tx) error { return reserve(tx, true) })
	if err != nil {
		return OrderReceipt{}, err
	}
	if !fresh {
		return receipt, nil
	}

	order, err := orders.CreateOnce(ctx, input.Intent)
	if err != nil {
		return receipt, nil
	}
	known := receipt
	known.State = "order_known"
	known.OrderURL = order.URI
	err = s.db.Update(func(tx *bolt.Tx) error {
		if _, err := s.execution(tx, input, hash); err != nil {
			return err
		}
		data, err := json.Marshal(executionRecord{hash, known})
		if err != nil {
			return err
		}
		return tx.Bucket(executionBucket).Put([]byte("claim:"+input.ClaimID), data)
	})
	if err != nil {
		return receipt, nil
	}
	return known, nil
}
