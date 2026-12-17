package control

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"palsproxy/agent/internal/usage"
	"palsproxy/agent/internal/usagequeue"
)

func TestUsageAcknowledgementControlsQueueDeletion(t *testing.T) {
	for _, body := range []string{"truncated", `{"batch_id":"batch","replayed":false}`, `{"batch_id":"batch","replayed":true}`, `{"batch_id":"wrong","replayed":false}`, `{"batch_id":"batch"}`, `{"batch_id":"batch","replayed":false} {}`, `{"batch_id":"batch","replayed":false,"extra":1}`} {
		dir := t.TempDir()
		os.Chmod(dir, 0700)
		queue, err := usagequeue.Open(dir, "fixture")
		if err != nil {
			t.Fatal(err)
		}
		batch := usage.Batch{ID: "batch", NodeID: "node", Usage: usage.Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now().UTC()}}
		if err := queue.Put(batch); err != nil {
			t.Fatal(err)
		}
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "POST" || r.URL.Path != "/api/v1/agent/usage" || r.Header.Get("Authorization") != "Bearer pm_"+strings.Repeat("a", 64) {
				t.Error("incorrect usage request")
			}
			if body == "truncated" {
				w.Header().Set("Content-Length", "1024")
			}
			w.Write([]byte(body))
		}))
		panel, err := NewPanel(server.URL, "pm_"+strings.Repeat("a", 64), true)
		if err != nil {
			t.Fatal(err)
		}
		valid := body == `{"batch_id":"batch","replayed":false}` || body == `{"batch_id":"batch","replayed":true}`
		sent, err := queue.DeliverOne(context.Background(), panel.SendUsage)
		if sent != valid || (err == nil) != valid {
			t.Fatalf("incorrect ack handling: %v", err)
		}
		var retry *RequestError
		if (errors.As(err, &retry) && retry.Retryable && retry.Interrupted) != (body == "truncated") {
			t.Fatal("unexpected usage retry classification")
		}
		pending, err := queue.Peek()
		if err != nil || (pending == nil) != valid {
			t.Fatal("queue deletion did not match acknowledgement")
		}
		panel.Close()
		server.Close()
		queue.Close()
	}
}
