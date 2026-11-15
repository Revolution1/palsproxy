package probe

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/privatedb"
	"strconv"
	"time"
)

type Store struct{ db *bolt.DB }
type receipt struct {
	Digest  string
	Started int64
	Result  *Result
}

func Open(directory string) (*Store, error) {
	db, err := privatedb.Open(directory, "probe.db")
	if err != nil {
		return nil, err
	}
	return &Store{db}, nil
}
func (s *Store) Close() error { return s.db.Close() }

// Execute reserves an attempt before networking. An interrupted attempt is never retried.
func (s *Store) Execute(ctx context.Context, runner *Runner, attempt string, node Node, target string, limit int) (Result, error) {
	return s.execute(ctx, runner, attempt, node, target, limit, true)
}

// Recover only reads the original attempt. A missing receipt never starts traffic.
func (s *Store) Recover(ctx context.Context, runner *Runner, attempt string, node Node, target string, limit int) (Result, error) {
	return s.execute(ctx, runner, attempt, node, target, limit, false)
}

func (s *Store) execute(ctx context.Context, runner *Runner, attempt string, node Node, target string, limit int, allowStart bool) (Result, error) {
	if _, err := uuid.Parse(attempt); err != nil {
		return Result{}, errors.New("probe_attempt_invalid")
	}
	now := time.Now().UTC()
	if limit < 1 || limit > 1000 {
		return Result{}, errors.New("probe_budget_invalid")
	}
	payload, _ := json.Marshal(struct {
		Node   Node
		Target string
		Point  string `json:",omitempty"`
	}{node, target, runner.point})
	hash := sha256.Sum256(payload)
	digest := hex.EncodeToString(hash[:])
	var replay *receipt
	err := s.db.Update(func(tx *bolt.Tx) error {
		attempts, e := tx.CreateBucketIfNotExists([]byte("attempts"))
		if e != nil {
			return e
		}
		if raw := attempts.Get([]byte(attempt)); raw != nil {
			var prior receipt
			if json.Unmarshal(raw, &prior) != nil {
				return errors.New("probe_storage_invalid")
			}
			if prior.Digest != digest {
				return errors.New("probe_attempt_conflict")
			}
			replay = &prior
			return nil
		}
		if !allowStart {
			replay = &receipt{Started: now.Unix()}
			return nil
		}
		if err := Validate(node, target, now); err != nil {
			return err
		}
		var used int
		cursor := attempts.Cursor()
		for key, value := cursor.First(); key != nil; key, value = cursor.Next() {
			var prior receipt
			if json.Unmarshal(value, &prior) != nil {
				return errors.New("probe_storage_invalid")
			}
			if prior.Started < now.Unix()-172800 {
				if e := cursor.Delete(); e != nil {
					return e
				}
				continue
			}
			if prior.Started/86400 == now.Unix()/86400 {
				used++
			}
		}
		if used >= limit {
			return errors.New("probe_budget_exceeded")
		}
		nodes, e := tx.CreateBucketIfNotExists([]byte("nodes"))
		if e != nil {
			return e
		}
		if raw := nodes.Get([]byte(node.ID)); raw != nil {
			last, e := strconv.ParseInt(string(raw), 10, 64)
			if e != nil {
				return errors.New("probe_storage_invalid")
			}
			if now.Unix()-last < 60 {
				return errors.New("probe_rate_limited")
			}
		}
		if e = nodes.Put([]byte(node.ID), []byte(strconv.FormatInt(now.Unix(), 10))); e != nil {
			return e
		}
		encoded, _ := json.Marshal(receipt{Digest: digest, Started: now.Unix()})
		return attempts.Put([]byte(attempt), encoded)
	})
	if err != nil {
		return Result{}, err
	}
	if replay != nil {
		if replay.Result != nil {
			return *replay.Result, nil
		}
		result := Result{Point: runner.point, NodeID: node.ID, Revision: node.Revision, SampledAt: time.Unix(replay.Started, 0).UTC(), Listener: "unverified", Handshake: "unverified", Egress: "unverified", Code: "probe_result_unknown"}
		if runner.point != "" {
			result.Target = target
		}
		return result, nil
	}
	result := runner.Run(ctx, node, target)
	err = s.db.Update(func(tx *bolt.Tx) error {
		encoded, _ := json.Marshal(receipt{Digest: digest, Started: now.Unix(), Result: &result})
		return tx.Bucket([]byte("attempts")).Put([]byte(attempt), encoded)
	})
	if err != nil {
		return Result{}, errors.New("probe_result_unknown")
	}
	return result, nil
}
