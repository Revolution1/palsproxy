package control

import (
	"encoding/json"
	"sync"
	"testing"
	"time"
)

func TestReporterSequenceAndRestart(t *testing.T) {
	r, err := NewReporter("0.1.0-dev")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 10, 31, 8, 0, 0, 0, time.FixedZone("test", 8*3600))
	first, err := r.Sample(now, 0, "not_configured")
	if err != nil {
		t.Fatal(err)
	}
	if first.Sequence != 1 || first.SampledAt != "2026-10-31T00:00:00Z" {
		t.Fatal(first)
	}
	if _, err = r.Sample(now, 0, "healthy"); err == nil {
		t.Fatal("accepted invented state")
	}
	second, _ := r.Sample(now, 1, "running")
	if second.Sequence != 2 || second.BootID != first.BootID {
		t.Fatal(second)
	}
	next, _ := NewReporter("0.1.0-dev")
	restart, _ := next.Sample(now, 0, "unknown")
	if restart.BootID == first.BootID || restart.Sequence != 1 {
		t.Fatal(restart)
	}
	data, _ := json.Marshal(first)
	var fields map[string]any
	json.Unmarshal(data, &fields)
	if len(fields) != 7 || fields["boot_id"] != first.BootID {
		t.Fatal(string(data))
	}
	r.sequence = maxSafeInteger
	if _, err = r.Sample(now, 0, "unknown"); err == nil {
		t.Fatal("overflow")
	}
}

func TestReporterConcurrentSamples(t *testing.T) {
	r, _ := NewReporter("test")
	var wg sync.WaitGroup
	values := make(chan uint64, 50)
	for range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			h, err := r.Sample(time.Now(), 0, "unknown")
			if err != nil {
				t.Error(err)
				return
			}
			values <- h.Sequence
		}()
	}
	wg.Wait()
	close(values)
	seen := map[uint64]bool{}
	for v := range values {
		if seen[v] {
			t.Fatal("duplicate sequence")
		}
		seen[v] = true
	}
	if len(seen) != 50 {
		t.Fatal(len(seen))
	}
}
