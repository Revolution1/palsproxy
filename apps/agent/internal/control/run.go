package control

import (
	"context"
	"errors"
	"time"
)

// Run reports control connectivity only. Core configuration is not implemented yet.
func Run(ctx context.Context, panel *Panel, reporter *Reporter) error {
	var pending *Heartbeat
	backoff := 60 * time.Second
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if pending == nil {
			report, err := reporter.Sample(time.Now(), 0, "not_configured")
			if err != nil {
				return err
			}
			pending = &report
		}
		_, err := panel.Heartbeat(ctx, *pending)
		delay := 30 * time.Second
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			var requestError *RequestError
			if !errors.As(err, &requestError) || !requestError.Retryable {
				return err
			}
			delay = backoff
			backoff = min(backoff*2, 5*time.Minute)
		} else {
			pending = nil
			backoff = 60 * time.Second
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}
