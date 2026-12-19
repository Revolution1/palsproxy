// Package usagequeue persists unacknowledged usage samples. Server-side deduplication
// and cumulative-to-delta accounting remain separate responsibilities.
package usagequeue

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"time"

	bolt "go.etcd.io/bbolt"
	"palsproxy/agent/internal/usage"
)

var pending = []byte("pending-v1")
var replaceable = []byte("replaceable-v1")
var identity = []byte("identity-v1")
var identifier = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)
var ErrFull = errors.New("usage queue is full; collection gap must be reported")

const maxBatches = 1024
const maxBytes = 32 * 1024 * 1024

type Batch = usage.Batch

type Queue struct{ db *bolt.DB }

// Open binds this private queue to a panel/machine identity supplied by the
// caller (a non-secret identifier, never a token). Another process cannot open
// the same database concurrently. bbolt commits sync to disk by default.
func Open(dir, binding string) (*Queue, error) {
	if binding == "" || len(binding) > 512 {
		return nil, errors.New("invalid usage identity")
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("usage directory must be private")
	}
	path := filepath.Join(dir, "usage.db")
	if info, err := os.Lstat(path); err == nil {
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 {
			return nil, errors.New("usage database must be private and regular")
		}
	} else if !os.IsNotExist(err) {
		return nil, errors.New("unable to inspect usage database")
	}
	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, errors.New("unable to open usage database")
	}
	err = db.Update(func(tx *bolt.Tx) error {
		meta, err := tx.CreateBucketIfNotExists(identity)
		if err != nil {
			return err
		}
		if previous := meta.Get([]byte("binding")); previous != nil && string(previous) != binding {
			return errors.New("usage database belongs to another identity")
		}
		if err := meta.Put([]byte("binding"), []byte(binding)); err != nil {
			return err
		}
		if _, err = tx.CreateBucketIfNotExists(replaceable); err != nil {
			return err
		}
		_, err = tx.CreateBucketIfNotExists(pending)
		return err
	})
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Queue{db}, nil
}

func (q *Queue) Close() error { return q.db.Close() }

func (q *Queue) Put(batch Batch) error { return q.put(batch, false) }

// PutLatest replaces only never-sent snapshots whose cumulative totals it covers.
func (q *Queue) PutLatest(batch Batch) error { return q.put(batch, true) }

func (q *Queue) put(batch Batch, latest bool) error {
	if _, err := usage.Encode(batch); err != nil {
		return err
	}
	if !identifier.MatchString(batch.ID) || !identifier.MatchString(batch.NodeID) || !identifier.MatchString(batch.Usage.Epoch) || batch.Usage.Revision == 0 || batch.Usage.SampledAt.IsZero() || len(batch.Usage.Members) > 1000 {
		return errors.New("invalid usage batch")
	}
	seen := map[string]bool{}
	for _, m := range batch.Usage.Members {
		if !identifier.MatchString(m.MemberID) || seen[m.MemberID] || m.UploadBytes < 0 || m.DownloadBytes < 0 || m.ActiveIPs < 0 {
			return errors.New("invalid member usage")
		}
		seen[m.MemberID] = true
	}
	data, err := json.Marshal(batch)
	if err != nil || len(data) > 384*1024 {
		return errors.New("usage batch too large or invalid")
	}
	return q.db.Update(func(tx *bolt.Tx) error {
		bucket := tx.Bucket(pending)
		if previous := bucket.Get([]byte(batch.ID)); previous != nil {
			if bytes.Equal(previous, data) {
				return nil
			}
			return errors.New("usage batch identity conflict")
		}
		if latest {
			c := bucket.Cursor()
			for k, v := c.First(); k != nil; k, v = c.Next() {
				if tx.Bucket(replaceable).Get(k) == nil {
					continue
				}
				var old Batch
				if json.Unmarshal(v, &old) != nil {
					return errors.New("invalid stored usage batch")
				}
				if covers(batch, old) {
					if err := tx.Bucket(replaceable).Delete(k); err != nil {
						return err
					}
					if err := c.Delete(); err != nil {
						return err
					}
				}
			}
		}
		count, size := 0, 0
		if err := bucket.ForEach(func(k, v []byte) error { count++; size += len(k) + len(v); return nil }); err != nil {
			return err
		}
		if count >= maxBatches || size+len(batch.ID)+len(data) > maxBytes {
			return ErrFull
		}
		if err := bucket.Put([]byte(batch.ID), data); err != nil {
			return err
		}
		if latest {
			return tx.Bucket(replaceable).Put([]byte(batch.ID), []byte{1})
		}
		return nil
	})
}

// Peek returns one pending batch without mutation. Ordering is stable by batch
// ID, not sampling time; accounting must support out-of-order delivery.
func (q *Queue) Peek() (*Batch, error) {
	var result *Batch
	err := q.db.View(func(tx *bolt.Tx) error {
		_, data := tx.Bucket(pending).Cursor().First()
		if data == nil {
			return nil
		}
		var batch Batch
		if err := json.Unmarshal(data, &batch); err != nil {
			return errors.New("invalid stored usage batch")
		}
		result = &batch
		return nil
	})
	return result, err
}

// Ack must only be called after an authenticated panel acknowledgement of this
// exact batch ID. Unknown/duplicate ACKs cannot remove another batch.
func (q *Queue) Ack(id string) error {
	if !identifier.MatchString(id) {
		return errors.New("invalid usage acknowledgement")
	}
	return q.db.Update(func(tx *bolt.Tx) error {
		if err := tx.Bucket(replaceable).Delete([]byte(id)); err != nil {
			return err
		}
		return tx.Bucket(pending).Delete([]byte(id))
	})
}

// claimNext fences a batch against coalescing before any network IO. The fence
// persists across lost replies/restarts and queue backups. Older queues without
// replaceable markers retain their pending batches unchanged.
func (q *Queue) claimNext() (*Batch, error) {
	var result *Batch
	err := q.db.Update(func(tx *bolt.Tx) error {
		k, v := tx.Bucket(pending).Cursor().First()
		if v == nil {
			return nil
		}
		var batch Batch
		if json.Unmarshal(v, &batch) != nil {
			return errors.New("invalid stored usage batch")
		}
		if err := tx.Bucket(replaceable).Delete(k); err != nil {
			return err
		}
		result = &batch
		return nil
	})
	return result, err
}
func covers(next, old Batch) bool {
	if next.NodeID != old.NodeID || next.Usage.Epoch != old.Usage.Epoch || next.Usage.Revision != old.Usage.Revision || next.Usage.SampledAt.Before(old.Usage.SampledAt) || len(next.Usage.Members) != len(old.Usage.Members) {
		return false
	}
	if len(next.Usage.Accesses) != len(old.Usage.Accesses) {
		return false
	}
	for i, a := range old.Usage.Accesses {
		b := next.Usage.Accesses[i]
		if a.AccessID != b.AccessID || a.MemberID != b.MemberID || a.UploadBytes > b.UploadBytes || a.DownloadBytes > b.DownloadBytes || (next.Usage.SampledAt.Equal(old.Usage.SampledAt) && a != b) {
			return false
		}
	}
	for _, a := range old.Usage.Members {
		found := false
		for _, b := range next.Usage.Members {
			if a.MemberID == b.MemberID {
				if b.UploadBytes < a.UploadBytes || b.DownloadBytes < a.DownloadBytes || (next.Usage.SampledAt.Equal(old.Usage.SampledAt) && (b.UploadBytes != a.UploadBytes || b.DownloadBytes != a.DownloadBytes)) {
					return false
				}
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}
