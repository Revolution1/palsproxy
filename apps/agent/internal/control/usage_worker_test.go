package control

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"palsproxy/agent/internal/usage"
	"palsproxy/agent/internal/usagequeue"
)

func TestUsageWorkerIntegration(t *testing.T) {
	if os.Getenv("PALSPROXY_USAGE_INTEGRATION") != "1" {
		t.Skip("requires isolated Worker fixture")
	}
	panel, err := NewPanel(os.Getenv("PALSPROXY_TEST_ORIGIN"), os.Getenv("PALSPROXY_TEST_MACHINE_TOKEN"), true)
	if err != nil {
		t.Fatal(err)
	}
	defer panel.Close()
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	q, err := usagequeue.Open(dir, "worker-integration")
	if err != nil {
		t.Fatal(err)
	}
	defer q.Close()
	batch := usage.Batch{ID: "go-usage-integration", NodeID: os.Getenv("PALSPROXY_TEST_NODE"), Usage: usage.Sample{Epoch: "go-epoch", Revision: 1, SampledAt: time.Now().UTC(), Members: []usage.Member{{MemberID: os.Getenv("PALSPROXY_TEST_MEMBER"), UploadBytes: 9007199254740993, DownloadBytes: 42}}}}
	if err := q.Put(batch); err != nil {
		t.Fatal(err)
	}
	backupDir := t.TempDir()
	os.Chmod(backupDir, 0700)
	if err := q.Backup(filepath.Join(backupDir, "usage.db")); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// Lose the first acknowledgement after the real Worker has committed it.
	originalTransport := panel.client.Transport
	panel.client.Transport = lostUsageAck{originalTransport}
	if sent, err := q.DeliverOne(ctx, panel.SendUsage); err == nil || sent {
		t.Fatal("lost acknowledgement must not delete the batch")
	}
	if pending, err := q.Peek(); err != nil || pending == nil || pending.ID != batch.ID {
		t.Fatal("unacknowledged committed batch was not retained")
	}
	panel.client.Transport = originalTransport
	if sent, err := q.DeliverOne(ctx, panel.SendUsage); err != nil || !sent {
		t.Fatalf("delivery failed: %v", err)
	}
	if pending, err := q.Peek(); err != nil || pending != nil {
		t.Fatal("acknowledged batch remained queued")
	}
	restored, err := usagequeue.Open(backupDir, "worker-integration")
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	if sent, err := restored.DeliverOne(ctx, panel.SendUsage); err != nil || !sent {
		t.Fatalf("restored queue replay failed: %v", err)
	}
	if pending, err := restored.Peek(); err != nil || pending != nil {
		t.Fatal("restored queue was not drained")
	}
	if id, err := panel.SendUsage(ctx, batch); err != nil || id != batch.ID {
		t.Fatalf("retry failed: %v", err)
	}
	batch.Usage.Members[0].DownloadBytes++
	if _, err := panel.SendUsage(ctx, batch); err == nil {
		t.Fatal("Worker accepted conflicting replay")
	}
}

type lostUsageAck struct{ upstream http.RoundTripper }

func (r lostUsageAck) RoundTrip(req *http.Request) (*http.Response, error) {
	response, err := r.upstream.RoundTrip(req)
	if err == nil {
		response.Body.Close()
		response.Body = io.NopCloser(strings.NewReader("{"))
	}
	return response, err
}
