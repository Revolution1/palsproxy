package managed

import (
	"crypto/rand"
	"encoding/hex"
	"errors"

	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/usagequeue"
)

// Capture commits cumulative samples. If only some nodes fit, committed samples
// remain safe to retry because receiver accounting uses cumulative counters.
func Capture(fleet *core.Fleet, queue *usagequeue.Queue) error {
	if queue == nil {
		return errors.New("usage queue is required")
	}
	samples, err := fleet.Samples()
	if err != nil {
		return errors.Join(err, queue.RecordGap("sampling_failed"))
	}
	for id, sample := range samples {
		if err := captureNode(queue, id, sample); err != nil {
			return err
		}
	}
	return nil
}
func captureNode(queue *usagequeue.Queue, id string, sample core.Usage) error {
	var entropy [16]byte
	if _, err := rand.Read(entropy[:]); err != nil {
		return errors.Join(err, queue.RecordGap("sampling_failed"))
	}
	if err := queue.PutLatest(usagequeue.Batch{ID: hex.EncodeToString(entropy[:]), NodeID: id, Usage: sample}); err != nil {
		reason := "sampling_failed"
		if errors.Is(err, usagequeue.ErrFull) {
			reason = "queue_full"
		}
		return errors.Join(err, queue.RecordGap(reason))
	}
	return nil
}
