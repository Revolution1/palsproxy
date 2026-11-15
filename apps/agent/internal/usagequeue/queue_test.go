package usagequeue

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"palsproxy/agent/internal/core"
)

func TestQueueAbruptExit(t *testing.T) {
	if dir := os.Getenv("PALSPROXY_QUEUE_CRASH_TEST"); dir != "" {
		q, err := Open(dir, "crash-fixture")
		if err != nil {
			os.Exit(2)
		}
		err = q.Put(Batch{ID: "committed", NodeID: "node", Usage: core.Usage{Epoch: "epoch", Revision: 1, SampledAt: time.Now().UTC()}})
		if err != nil {
			os.Exit(3)
		}
		os.Exit(0) // intentionally bypass Close and deferred cleanup
	}
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestQueueAbruptExit$")
	cmd.Env = append(os.Environ(), "PALSPROXY_QUEUE_CRASH_TEST="+dir)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("child failed: %v %s", err, output)
	}
	q, err := Open(dir, "crash-fixture")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	batch, err := q.Peek()
	if err != nil || batch == nil || batch.ID != "committed" {
		t.Fatal("committed batch lost after abrupt process exit")
	}
}

func TestQueueRecoveryAndAcknowledgement(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	q, err := Open(dir, "panel-a/machine-a")
	if err != nil {
		t.Fatal(err)
	}
	batch := Batch{ID: "batch-a", NodeID: "node-a", Usage: core.Usage{Epoch: "epoch-a", Revision: 1, SampledAt: time.Now().UTC(), Members: []core.MemberUsage{{MemberID: "alice", UploadBytes: 12, DownloadBytes: 34}}}}
	if err := q.Put(batch); err != nil {
		t.Fatal(err)
	}
	if err := q.Put(batch); err != nil {
		t.Fatal(err)
	}
	changed := batch
	changed.NodeID = "node-b"
	if err := q.Put(changed); err == nil {
		t.Fatal("overwrote pending batch")
	}
	if err := q.Close(); err != nil {
		t.Fatal(err)
	}
	if wrong, err := Open(dir, "panel-b/machine-a"); err == nil {
		wrong.Close()
		t.Fatal("opened another identity queue")
	}
	q, err = Open(dir, "panel-a/machine-a")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	restored, err := q.Peek()
	if err != nil || restored == nil || restored.ID != batch.ID || restored.Usage.Members[0].DownloadBytes != 34 {
		t.Fatal("lost pending usage on reopen")
	}
	if err := q.Ack("unknown-batch"); err != nil {
		t.Fatal(err)
	}
	if restored, err := q.Peek(); err != nil || restored == nil {
		t.Fatal("wrong acknowledgement deleted usage")
	}
	if err := q.Ack(batch.ID); err != nil {
		t.Fatal(err)
	}
	if err := q.Ack(batch.ID); err != nil {
		t.Fatal(err)
	}
	if restored, err := q.Peek(); err != nil || restored != nil {
		t.Fatal("acknowledged batch retained")
	}
	for i := 0; i < maxBatches; i++ {
		batch.ID = fmt.Sprintf("batch-%04d", i)
		if err := q.Put(batch); err != nil {
			t.Fatal(err)
		}
	}
	batch.ID = "overflow"
	if err := q.Put(batch); !errors.Is(err, ErrFull) {
		t.Fatal("queue limit not enforced")
	}
	if err := q.RecordGap("queue_full"); err != nil {
		t.Fatal(err)
	}
	if err := q.RecordGap("queue_full"); err != nil {
		t.Fatal(err)
	}
	if err := q.Close(); err != nil {
		t.Fatal(err)
	}
	q, err = Open(dir, "panel-a/machine-a")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	gaps, err := q.Gaps()
	if err != nil || len(gaps) != 1 || gaps[0].Count != 2 || gaps[0].Reason != "queue_full" {
		t.Fatal("gap not persisted independently of full queue")
	}
	if restored, err := q.Peek(); err != nil || restored.ID != "batch-0000" {
		t.Fatal("overflow discarded old usage")
	}
}

func TestQueuePrivateFiles(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	if err := os.Symlink(filepath.Join(dir, "absent"), filepath.Join(dir, "usage.db")); err != nil {
		t.Fatal(err)
	}
	if q, err := Open(dir, "binding"); err == nil {
		q.Close()
		t.Fatal("followed symlink")
	}
	os.Remove(filepath.Join(dir, "usage.db"))
	os.Chmod(dir, 0755)
	if q, err := Open(dir, "binding"); err == nil {
		q.Close()
		t.Fatal("accepted public directory")
	}
}
