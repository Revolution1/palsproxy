package usage

import (
	"encoding/json"
	"math"
	"os"
	"reflect"
	"testing"
	"time"
)

func TestWirePreservesCounters(t *testing.T) {
	b := Batch{ID: "batch", NodeID: "node", Usage: Sample{Epoch: "epoch", Revision: 1, SampledAt: time.Now(), Members: []Member{{MemberID: "alice", UploadBytes: math.MaxInt64, DownloadBytes: 9007199254740993, ActiveIPs: 2}}}}
	data, err := Encode(b)
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatal(err)
	}
	m := value["members"].([]any)[0].(map[string]any)
	if m["upload_bytes"] != "9223372036854775807" || m["download_bytes"] != "9007199254740993" || len(m) != 3 {
		t.Fatal("lossy or excessive wire fields")
	}
	b.Usage.Members[0].UploadBytes = -1
	if _, err := Encode(b); err == nil {
		t.Fatal("accepted negative bytes")
	}
}

func TestSharedWorkerWireFixture(t *testing.T) {
	at, err := time.Parse(time.RFC3339Nano, "2026-10-31T00:00:00.123456789Z")
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := Encode(Batch{ID: "batch", NodeID: "node", Usage: Sample{Epoch: "epoch", Revision: 1, SampledAt: at, Members: []Member{{MemberID: "alice", UploadBytes: math.MaxInt64, DownloadBytes: 9007199254740993}}}})
	if err != nil {
		t.Fatal(err)
	}
	fixture, err := os.ReadFile("../../../../packages/contracts/fixtures/agent-usage.json")
	if err != nil {
		t.Fatal(err)
	}
	var expected, actual any
	if err := json.Unmarshal(fixture, &expected); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(encoded, &actual); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(expected, actual) {
		t.Fatal("Go encoding differs from Worker contract fixture")
	}
}
