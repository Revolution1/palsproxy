package usagequeue

import (
	"encoding/json"
	"errors"
	"time"

	bolt "go.etcd.io/bbolt"
)

// Gap summaries are bounded by reason, separate from a possibly full queue.
// They indicate uncertain coverage, not an estimate of lost byte counts.
type Gap struct {
	Reason          string
	Count           uint64
	FirstAt, LastAt time.Time
}

func (q *Queue) RecordGap(reason string) error {
	switch reason {
	case "sampling_failed", "queue_full", "shutdown_tail", "configuration_tail":
	default:
		return errors.New("invalid usage gap reason")
	}
	return q.db.Update(func(tx *bolt.Tx) error {
		bucket, err := tx.CreateBucketIfNotExists([]byte("gaps-v1"))
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		gap := Gap{Reason: reason, FirstAt: now}
		if data := bucket.Get([]byte(reason)); data != nil {
			if json.Unmarshal(data, &gap) != nil {
				return errors.New("invalid stored gap")
			}
		}
		if gap.Count < 9007199254740991 {
			gap.Count++
		}
		gap.LastAt = now
		data, err := json.Marshal(gap)
		if err != nil {
			return err
		}
		return bucket.Put([]byte(reason), data)
	})
}

func (q *Queue) Gaps() ([]Gap, error) {
	result := []Gap{}
	err := q.db.View(func(tx *bolt.Tx) error {
		bucket := tx.Bucket([]byte("gaps-v1"))
		if bucket == nil {
			return nil
		}
		return bucket.ForEach(func(_, data []byte) error {
			var gap Gap
			if json.Unmarshal(data, &gap) != nil {
				return errors.New("invalid stored gap")
			}
			result = append(result, gap)
			return nil
		})
	})
	return result, err
}
