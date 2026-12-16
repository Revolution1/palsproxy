package managed

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/usage"
	"palsproxy/agent/internal/usagequeue"
)

func TestDeliveryBackoffPreservesBatchAndCancels(t *testing.T) {
	for _, status := range []int{429, 503} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			dir := t.TempDir()
			os.Chmod(dir, 0700)
			q, err := usagequeue.Open(dir, "backoff")
			if err != nil {
				t.Fatal(err)
			}
			defer q.Close()
			if err := q.Put(usage.Batch{ID: "batch", NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now()}}); err != nil {
				t.Fatal(err)
			}
			var requests atomic.Int32
			received := make(chan struct{}, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				requests.Add(1)
				w.WriteHeader(status)
				select {
				case received <- struct{}{}:
				default:
				}
			}))
			defer server.Close()
			panel, err := control.NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
			if err != nil {
				t.Fatal(err)
			}
			defer panel.Close()
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			done := make(chan error, 1)
			reporter, _ := control.NewReporter("test")
			go func() { done <- deliverWithInterval(ctx, panel, q, reporter, DefaultTimings().UsageFlush) }()
			select {
			case <-received:
			case <-time.After(5 * time.Second):
				t.Fatal("no delivery")
			}
			select {
			case err := <-done:
				t.Fatalf("temporary failure terminated delivery: %v", err)
			case <-time.After(250 * time.Millisecond):
			}
			if requests.Load() != 1 {
				t.Fatal("failure retried without backoff")
			}
			beat, _ := reporter.Sample(time.Now(), 0, "running")
			if len(beat.Logs) != 1 || beat.Logs[0].Code != "usage_retry" || beat.Logs[0].Status != status {
				t.Fatal("missing usage retry log")
			}
			cancel()
			select {
			case err := <-done:
				if !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
			case <-time.After(time.Second):
				t.Fatal("backoff did not cancel")
			}
			if b, err := q.Peek(); err != nil || b == nil || b.ID != "batch" {
				t.Fatal("failed batch lost")
			}
		})
	}
}
