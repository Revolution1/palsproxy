package usagequeue

import (
	"os"
	"palsproxy/agent/internal/usage"
	"path/filepath"
	"testing"
	"time"
)

func TestBackupPreservesPendingIdentityAndGaps(t *testing.T) {
	source := t.TempDir()
	os.Chmod(source, 0700)
	q, err := Open(source, "panel-machine")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	batch := Batch{ID: "backup-batch", NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now().UTC()}}
	if err = q.Put(batch); err != nil {
		t.Fatal(err)
	}
	if err = q.RecordGap("sampling_failed"); err != nil {
		t.Fatal(err)
	}
	target := t.TempDir()
	os.Chmod(target, 0700)
	path := filepath.Join(target, "usage.db")
	if err = q.Backup(path); err != nil {
		t.Fatal(err)
	}
	if err = q.Backup(path); err == nil {
		t.Fatal("backup overwrote existing file")
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("backup permissions")
	}
	if other, err := Open(target, "other-machine"); err == nil {
		other.Close()
		t.Fatal("backup changed machine binding")
	}
	restored, err := Open(target, "panel-machine")
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	pending, err := restored.Peek()
	if err != nil || pending == nil || pending.ID != batch.ID || !pending.Usage.SampledAt.Equal(batch.Usage.SampledAt) {
		t.Fatal("backup changed pending batch")
	}
	gaps, err := restored.Gaps()
	if err != nil || len(gaps) != 1 || gaps[0].Reason != "sampling_failed" {
		t.Fatal("backup lost gaps")
	}
}
