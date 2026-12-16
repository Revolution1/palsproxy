package managed

import (
	"context"
	"errors"
	"time"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/usagequeue"
)

// deliver runs independently from configuration polling so queued samples can
// drain during control-plane backoff. One worker owns delivery for this queue.
// Permanent rejection retains the batch and ends managed operation for repair.
func deliverWithInterval(ctx context.Context, panel *control.Panel, queue *usagequeue.Queue, reporter *control.Reporter, interval time.Duration) error {
	if queue == nil {
		return errors.New("usage queue is required")
	}
	backoff := time.Minute
	sentBefore := false
	for {
		sent, err := queue.DeliverOne(ctx, panel.SendUsage)
		delay := 100 * time.Millisecond // at most 600 requests/minute, including backlog
		if err != nil {
			if ctx.Err() != nil {
				return context.Cause(ctx)
			}
			var requestError *control.RequestError
			if !errors.As(err, &requestError) || !requestError.Retryable {
				return err
			}
			reporter.Log(control.AgentLog{Code: "usage_retry", Status: requestError.Status})
			delay = backoff
			backoff = min(2*backoff, 5*time.Minute)
		} else {
			if sent && backoff > time.Minute {
				reporter.Log(control.AgentLog{Code: "usage_recovered"})
			}
			backoff = time.Minute
			if sent {
				sentBefore = true
			}
			if !sent {
				delay = interval
				if !sentBefore {
					delay = time.Second
				}
			}
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return context.Cause(ctx)
		case <-timer.C:
		}
	}
}
