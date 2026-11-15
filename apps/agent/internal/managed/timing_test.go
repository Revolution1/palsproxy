package managed

import (
	"testing"
	"time"
)

func TestEconomyTimingKeepsAuthorityFresh(t *testing.T) {
	v := DefaultTimings()
	if err := v.Validate(); err != nil {
		t.Fatal(err)
	}
	if v.Sync != time.Minute || v.Certificates != 5*time.Minute || v.UsageFlush != 5*time.Minute {
		t.Fatal("budget model and default cadence differ")
	}
	v.Sync = 90 * time.Second
	if v.Validate() == nil {
		t.Fatal("allows stale authority interval")
	}
}
