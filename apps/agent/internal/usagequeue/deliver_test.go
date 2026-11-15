package usagequeue

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"palsproxy/agent/internal/usage"
)

func TestDeliveryLostAcknowledgement(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	q, err := Open(dir, "delivery-fixture")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	batch := Batch{ID: "stable-batch", NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now().UTC()}}
	if err := q.Put(batch); err != nil {
		t.Fatal(err)
	}
	commits := map[string]int{}
	// Receiver commits, but its response is lost. Queue must retain the batch.
	if sent, err := q.DeliverOne(context.Background(), func(_ context.Context, b Batch) (string, error) {
		commits[b.ID] = 1
		return "", errors.New("response lost")
	}); err == nil || sent {
		t.Fatal("lost response deleted batch")
	}
	if sent, err := q.DeliverOne(context.Background(), func(_ context.Context, b Batch) (string, error) { return "another-batch", nil }); err == nil || sent {
		t.Fatal("wrong acknowledgement deleted batch")
	}
	if sent, err := q.DeliverOne(context.Background(), func(_ context.Context, b Batch) (string, error) {
		if b.ID != batch.ID || !b.Usage.SampledAt.Equal(batch.Usage.SampledAt) {
			t.Fatal("retry changed batch")
		}
		if _, exists := commits[b.ID]; !exists {
			commits[b.ID] = 1
		}
		return b.ID, nil
	}); err != nil || !sent {
		t.Fatal("valid acknowledgement did not drain batch")
	}
	if len(commits) != 1 {
		t.Fatal("retry changed deduplication identity")
	}
	if sent, err := q.DeliverOne(context.Background(), nil); err != nil || sent {
		t.Fatal("empty queue attempted delivery")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := q.DeliverOne(ctx, nil); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation ignored")
	}
}
