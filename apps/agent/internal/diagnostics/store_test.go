package diagnostics

import (
	"context"
	"github.com/google/uuid"
	"os"
	"testing"
	"time"
)

func TestReadRestartAndIsolation(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	s := Start(dir, "machine")
	q := Query{ID: uuid.NewString(), From: time.Now().Unix() - 3600, Until: time.Now().Unix() + 60, Filter: "all"}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for range 60 {
		s.Record(Event{Code: "handshake_failed", Node: q.ID, Protocol: "trojan"})
	}
	page := s.Read(ctx, q)
	if page.Unavailable || len(page.Items) != 50 || page.Next == nil {
		t.Fatalf("first page: unavailable %v length %d", page.Unavailable, len(page.Items))
	}
	q.Before = page.Next
	s.Record(Event{Code: "sync_retry", Reason: "interrupted"})
	s.Close()
	s = Start(dir, "machine")
	defer s.Close()
	if p := s.Read(ctx, q); len(p.Items) != 10 || p.Next != nil || p.Items[0].ID != 10 {
		t.Fatal("cursor not stable after restart")
	}
	q.Before = nil
	q.Filter = "control"
	if p := s.Read(ctx, q); len(p.Items) != 1 || p.Items[0].Reason != "interrupted" {
		t.Fatal("wrong control events")
	}
	if other, err := open(dir, "other", pageLimit); err == nil {
		other.Close()
		t.Fatal("cross-machine reuse")
	}
	q.Filter = "raw"
	if !s.Read(ctx, q).Unavailable {
		t.Fatal("arbitrary query")
	}
}

func TestDiskCapAndAggregates(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	const pages = 128
	db, err := open(dir, "test", pages)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	node := uuid.NewString()
	ctx := context.Background()
	q := Query{ID: node, From: 1, Until: 50000, Filter: "connections"}
	for i := 0; i < 10000; i += 100 {
		batch := make([]Event, 100)
		for j := range batch {
			batch[j] = Event{At: int64(i + j + 60), Code: "handshake_failed", Node: node, Protocol: "trojan", Count: 1}
		}
		if err := appendBatch(db, batch, pages); err != nil {
			t.Fatal(err)
		}
	}
	e := Event{At: 10100, Code: "outbound_connected", Node: node, Protocol: "trojan", Count: 1}
	if err := appendBatch(db, []Event{e, e}, pages); err != nil {
		t.Fatal(err)
	}
	list, err := os.ReadDir(dir)
	if err != nil || len(list) != 1 {
		t.Fatal("unexpected auxiliary files")
	}
	info, _ := list[0].Info()
	if info.Size() > pages*pageSize || info.Mode().Perm() != 0600 {
		t.Fatal("unsafe storage")
	}
	var oldest int
	if err := db.QueryRow("SELECT MIN(id) FROM events").Scan(&oldest); err != nil || oldest <= 1 {
		t.Fatal("no eviction")
	}
	page, err := queryPage(ctx, db, q)
	if err != nil || len(page.Items) == 0 || page.Items[0].Count != 2 {
		t.Fatalf("missing aggregate: %v", err)
	}
	q.Filter = "problems"
	if p, err := queryPage(ctx, db, q); err != nil || len(p.Items) == 0 || p.Items[0].ID != 10000 {
		t.Fatal("latest failure lost")
	}
}
