package managed

import (
	"errors"
	"time"
)

// Timings separates authority freshness from infrequent task/usage delivery.
type Timings struct{ Sync, Certificates, UsageFlush time.Duration }

func DefaultTimings() Timings {
	return Timings{time.Minute, 5 * time.Minute, 5 * time.Minute}
}
func (v Timings) Validate() error {
	if v.Sync < 30*time.Second || v.Sync > time.Minute || v.Certificates < 30*time.Second || v.Certificates > 5*time.Minute || v.UsageFlush < 30*time.Second || v.UsageFlush > 15*time.Minute {
		return errors.New("invalid managed reporting intervals")
	}
	return nil
}
