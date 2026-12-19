package core

import (
	"testing"
	"time"
)

// A client can read the echo before the server's WritePacket returns and
// records the successful download. Require both directions to settle to the
// exact payload totals, without delaying successful samples.
func awaitEchoUsage(t *testing.T, read func() (Usage, error), bytesFor func(string) int64) Usage {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for {
		sample, err := read()
		if err != nil {
			t.Fatal(err)
		}
		if len(sample.Members) != 2 {
			t.Fatal("missing member counters")
		}
		complete := true
		for _, m := range sample.Members {
			expected := bytesFor(m.MemberID)
			if m.UploadBytes != expected || m.DownloadBytes != expected || m.ActiveIPs != 0 {
				if m.UploadBytes > expected || m.DownloadBytes > expected || m.ActiveIPs != 0 || time.Now().After(deadline) {
					t.Fatalf("expected %d bytes each way and no active IPs, got %+v", expected, m)
				}
				complete = false
			}
		}
		if complete {
			return sample
		}
		time.Sleep(time.Millisecond)
	}
}
