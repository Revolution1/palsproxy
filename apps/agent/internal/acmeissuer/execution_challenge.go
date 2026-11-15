package acmeissuer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"time"

	bolt "go.etcd.io/bbolt"
)

var challengeBucket = []byte("issuer-challenges-v1")

type ChallengeClaim struct {
	CreateClaim
	Proof DNSProof `json:"proof"`
}
type ChallengeReceipt struct {
	OrderReceipt
	Proof           DNSProof `json:"proof"`
	AcceptanceState string   `json:"acceptance_state"`
}
type challengeRecord struct {
	InputHash string
	Receipt   ChallengeReceipt
}

func (s *AccountStore) challenge(tx *bolt.Tx, input ChallengeClaim, hash string, order OrderReceipt) (ChallengeReceipt, error) {
	b := tx.Bucket(challengeBucket)
	if b == nil {
		return ChallengeReceipt{}, ErrExecutionMissing
	}
	raw := b.Get([]byte(input.ClaimID))
	if raw == nil {
		return ChallengeReceipt{}, ErrExecutionMissing
	}
	var r challengeRecord
	if len(raw) > 16384 || json.Unmarshal(raw, &r) != nil || r.InputHash != hash || r.Receipt.Proof != input.Proof || r.Receipt.OrderReceipt != order {
		return ChallengeReceipt{}, ErrExecutionConflict
	}
	switch r.Receipt.AcceptanceState {
	case "submitted", "pending", "processing", "valid":
	default:
		return ChallengeReceipt{}, ErrExecutionConflict
	}
	return r.Receipt, nil
}
func (s *AccountStore) challengeInput(ctx context.Context, input ChallengeClaim) (string, OrderReceipt, error) {
	hash, err := input.CreateClaim.validate()
	if err != nil {
		return "", OrderReceipt{}, err
	}
	order, err := s.LookupOrder(ctx, input.CreateClaim)
	if err != nil {
		return "", OrderReceipt{}, err
	}
	p := input.Proof
	decoded, decodeErr := base64.RawURLEncoding.DecodeString(p.Value)
	if decodeErr != nil || len(decoded) != 32 || base64.RawURLEncoding.EncodeToString(decoded) != p.Value || len(p.Name) > 253 || len(p.AuthorizationURL) > 2048 || len(p.ChallengeURL) > 2048 {
		return "", OrderReceipt{}, ErrInput
	}
	if order.State != "order_known" || p.Intent != input.Intent || p.OrderURL != order.OrderURL || p.AuthorizationState != "pending" || p.ChallengeState != "pending" || p.Name != "_acme-challenge."+input.ServerName || !s.client.allowed(p.AuthorizationURL) || !s.client.allowed(p.ChallengeURL) {
		return "", OrderReceipt{}, ErrExecutionConflict
	}
	return hash, order, nil
}

// LookupChallenge reads the retained acceptance fact only, even after revocation.
// To learn the current CA authorization state, separately read the original order.
func (s *AccountStore) LookupChallenge(ctx context.Context, input ChallengeClaim) (ChallengeReceipt, error) {
	hash, order, err := s.challengeInput(ctx, input)
	if err != nil {
		return ChallengeReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var receipt ChallengeReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var e error; receipt, e = s.challenge(tx, input, hash, order); return e })
	return receipt, err
}

// ExecuteChallenge reserves once before acceptance. Exact replays never send
// another CA acceptance, including when a response was lost or malformed.
func (s *AccountStore) ExecuteChallenge(ctx context.Context, input ChallengeClaim) (ChallengeReceipt, error) {
	hash, order, err := s.challengeInput(ctx, input)
	if err != nil {
		return ChallengeReceipt{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var existing ChallengeReceipt
	err = s.db.View(func(tx *bolt.Tx) error { var e error; existing, e = s.challenge(tx, input, hash, order); return e })
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, ErrExecutionMissing) {
		return ChallengeReceipt{}, err
	}
	orders, err := s.boundOrders(ctx, input.AccountURL, input.AccountKeySHA256)
	if err != nil {
		return ChallengeReceipt{}, err
	}
	fresh, err := orders.ReadDNS(ctx, input.Intent, order.OrderURL)
	if err != nil {
		return ChallengeReceipt{}, err
	}
	receipt := ChallengeReceipt{OrderReceipt: order, Proof: input.Proof, AcceptanceState: "submitted"}
	var visible TXTVisibility
	if fresh.AuthorizationURL != input.Proof.AuthorizationURL {
		return ChallengeReceipt{}, ErrChallengeChanged
	}
	if fresh.AuthorizationState == "valid" {
		receipt.AcceptanceState = "valid"
	} else {
		if fresh != input.Proof {
			return ChallengeReceipt{}, ErrChallengeChanged
		}
		resolver := s.publicDNS
		if resolver == nil {
			resolver = sharedPublicTXTResolver
		}
		visible = resolver.observe(ctx, fresh)
		if !freshTXTVisibility(visible, time.Now()) {
			return ChallengeReceipt{}, ErrUnavailable
		}
	}
	if ctx.Err() != nil {
		return ChallengeReceipt{}, ctx.Err()
	}
	err = s.db.Update(func(tx *bolt.Tx) error {
		b, e := tx.CreateBucketIfNotExists(challengeBucket)
		if e != nil {
			return e
		}
		if b.Get([]byte(input.ClaimID)) != nil {
			return ErrExecutionConflict
		}
		if b.Stats().KeyN >= maxExecutions {
			return ErrExecutionFull
		}
		raw, e := json.Marshal(challengeRecord{hash, receipt})
		if e != nil {
			return e
		}
		return b.Put([]byte(input.ClaimID), raw)
	})
	if err != nil {
		return ChallengeReceipt{}, err
	}
	if receipt.AcceptanceState == "valid" {
		return receipt, nil
	}
	state, err := orders.acceptDNSOnce(ctx, input.Proof, func() error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !freshTXTVisibility(visible, time.Now()) {
			return ErrUnavailable
		}
		return nil
	})
	if err != nil {
		return receipt, nil
	}
	known := receipt
	known.AcceptanceState = state
	err = s.db.Update(func(tx *bolt.Tx) error {
		if _, e := s.challenge(tx, input, hash, order); e != nil {
			return e
		}
		raw, e := json.Marshal(challengeRecord{hash, known})
		if e != nil {
			return e
		}
		return tx.Bucket(challengeBucket).Put([]byte(input.ClaimID), raw)
	})
	if err != nil {
		return receipt, nil
	}
	return known, nil
}
func freshTXTVisibility(v TXTVisibility, now time.Time) bool {
	age := now.Unix() - v.ObservedAt
	return v.State == "visible" && v.TTL > 0 && age >= 0 && age < 60 && uint64(age) < uint64(v.TTL)
}
