package usagequeue

import (
	"context"
	"errors"
	"os"
	"palsproxy/agent/internal/usage"
	"testing"
	"time"
)

func TestLatestPreservesUnknownSendAndRestart(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	q, err := Open(dir, "latest")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	sample := func(id string, n int64) Batch {
		return Batch{ID: id, NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: now.Add(time.Duration(n) * time.Second), Members: []usage.Member{{MemberID: "member", UploadBytes: n}}}}
	}
	if err := q.PutLatest(sample("a", 1)); err != nil {
		t.Fatal(err)
	}
	if err := q.PutLatest(sample("b", 2)); err != nil {
		t.Fatal(err)
	}
	b, _ := q.Peek()
	if b == nil || b.ID != "b" {
		t.Fatal("unsent cumulative snapshot not coalesced")
	}
	_, err = q.DeliverOne(context.Background(), func(_ context.Context, b Batch) (string, error) {
		if b.ID != "b" {
			t.Fatal("wrong claim")
		}
		if e := q.PutLatest(sample("c", 3)); e != nil {
			t.Fatal(e)
		}
		return "", errors.New("lost reply")
	})
	if err == nil {
		t.Fatal("expected unknown result")
	}
	q.Close()
	q = nil
	q, err = Open(dir, "latest")
	if err != nil {
		t.Fatal(err)
	}
	if err := q.PutLatest(sample("d", 4)); err != nil {
		t.Fatal(err)
	}
	b, _ = q.Peek()
	if b == nil || b.ID != "b" || b.Usage.Members[0].UploadBytes != 2 {
		t.Fatal("unknown send changed after restart")
	}
	if _, err = q.DeliverOne(context.Background(), func(_ context.Context, b Batch) (string, error) { return b.ID, nil }); err != nil {
		t.Fatal(err)
	}
	b, _ = q.Peek()
	if b == nil || b.ID != "d" || b.Usage.Members[0].UploadBytes != 4 {
		t.Fatal("latest cumulative total lost")
	}
	changed := sample("e", 5)
	changed.Usage.Epoch = "other"
	if err := q.PutLatest(changed); err != nil {
		t.Fatal(err)
	}
	_ = q.Ack("d")
	b, _ = q.Peek()
	if b == nil || b.ID != "e" {
		t.Fatal("epoch boundary coalesced")
	}

	defer func() {
		if q != nil {
			q.Close()
		}
	}()
}

func TestLatestDoesNotHideCounterOrGrantConflicts(t *testing.T) {
	base := Batch{NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now(), Members: []usage.Member{{MemberID: "a", UploadBytes: 10}, {MemberID: "b", DownloadBytes: 20}}}}
	for _, kind := range []string{"regression", "membership", "revision", "same_time"} {
		next := base
		next.Usage.Members = append([]usage.Member(nil), base.Usage.Members...)
		next.Usage.SampledAt = base.Usage.SampledAt.Add(time.Second)
		switch kind {
		case "regression":
			next.Usage.Members[0].UploadBytes = 9
		case "membership":
			next.Usage.Members[0].MemberID = "other"
		case "revision":
			next.Usage.Revision = 2
		case "same_time":
			next.Usage.SampledAt = base.Usage.SampledAt
			next.Usage.Members[0].UploadBytes = 11
		}
		if covers(next, base) {
			t.Fatalf("coalesced %s", kind)
		}
	}
}
