// Package managed coordinates the control client and real proxy runtimes.
package managed

import (
	"context"
	"errors"
	"time"

	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/usagequeue"
)

// Sync applies one authenticated snapshot, then reports the actual core state.
// Transient panel failures keep the last applied runtime alive during backoff.
// Explicit authorization failures still close all listeners.
func Sync(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machineID string, queue *usagequeue.Queue) error {
	return syncOnce(ctx, panel, reporter, fleet, machineID, queue)
}
func syncOnce(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machineID string, queue *usagequeue.Queue) error {
	if queue == nil {
		_ = fleet.Close()
		return errors.New("usage queue is required")
	}
	stop := func(err error) error {
		if fleet.State().CoreState == "running" {
			if captureErr := Capture(fleet, queue); captureErr != nil {
				err = errors.New("usage capture failed before stop")
			}
			if gapErr := queue.RecordGap("shutdown_tail"); gapErr != nil {
				err = errors.New("usage gap could not be persisted")
			}
		}
		if closeErr := fleet.Close(); closeErr != nil {
			return errors.New("managed nodes could not be stopped")
		}
		return err
	}
	panelFailure := func(err error) error {
		var request *control.RequestError
		if ctx.Err() != nil || !errors.As(err, &request) || !request.Retryable {
			return stop(err)
		}
		if fleet.State().CoreState == "running" {
			if captureErr := Capture(fleet, queue); captureErr != nil {
				return stop(captureErr)
			}
		}
		return err
	}
	before := fleet.State()
	observationHeartbeat, observationPresence, err := currentObservation(reporter, fleet)
	if err != nil {
		return stop(err)
	}
	snapshot, err := panel.Exchange(ctx, machineID, observationHeartbeat, observationPresence)
	if err != nil {
		return panelFailure(err)
	}
	if err = Capture(fleet, queue); err != nil {
		return stop(err)
	}
	previous, _ := fleet.Samples()
	boundaryRecorded := false
	if fleet.State().CoreState == "running" && fleet.State().AppliedRevision != snapshot.Revision {
		if err = queue.RecordGap("configuration_tail"); err != nil {
			return stop(err)
		}
		boundaryRecorded = true
	}
	if err = fleet.Apply(snapshot); err != nil {
		if len(previous) > 0 && !boundaryRecorded {
			if gapErr := queue.RecordGap("configuration_tail"); gapErr != nil {
				return stop(gapErr)
			}
		}
		err = stop(err)
		if errors.Is(err, core.ErrCertificateUnavailable) {
			panel.CertificateRecovery(true)
			// Report failure without acknowledging an unapplied revision, while
			// the independent certificate loop prepares and receives material.
			heartbeat, sampleErr := reporter.Sample(time.Now(), fleet.State().AppliedRevision, "failed")
			if sampleErr != nil {
				return sampleErr
			}
			if _, heartbeatErr := panel.Heartbeat(ctx, heartbeat); heartbeatErr != nil {
				return heartbeatErr
			}
		}
		return err
	}
	panel.CertificateRecovery(false)
	runtimeChanged := false
	current, _ := fleet.Samples()
	if !boundaryRecorded {
		for id, before := range previous {
			if after, ok := current[id]; !ok || after.Epoch != before.Epoch {
				runtimeChanged = true
				if err := queue.RecordGap("configuration_tail"); err != nil {
					return stop(err)
				}
				break
			}
		}
	}
	if err = Capture(fleet, queue); err != nil {
		return stop(err)
	}
	if runtimeChanged || before.AppliedRevision != fleet.State().AppliedRevision || before.CoreState != fleet.State().CoreState {
		state := fleet.State()
		heartbeat, err := reporter.Sample(time.Now(), state.AppliedRevision, state.CoreState)
		if err != nil {
			return stop(err)
		}
		var observation *control.Presence
		if state.CoreState == "running" {
			samples, sampleErr := fleet.Samples()
			if sampleErr != nil {
				return stop(sampleErr)
			}
			presence, presenceErr := control.PresenceSnapshot(heartbeat, samples, time.Now())
			if presenceErr != nil {
				return stop(presenceErr)
			}
			certificates := fleet.AppliedCertificates()
			tlsNodes := map[string]bool{}
			for _, node := range snapshot.Nodes {
				if node.Settings.UsesTLS() {
					tlsNodes[node.ID] = true
				}
			}
			if len(certificates) != len(tlsNodes) {
				return stop(errors.New("applied certificate observations are incomplete"))
			}
			for i := range presence.Nodes {
				metadata, ok := certificates[presence.Nodes[i].ID]
				if !tlsNodes[presence.Nodes[i].ID] {
					if ok {
						return stop(errors.New("unexpected certificate observation for non-TLS node"))
					}
					continue
				}
				if !ok {
					return stop(errors.New("applied certificate observation is missing"))
				}
				presence.Nodes[i].Certificate = &metadata
			}
			observation = &presence
		}
		if _, err = panel.Report(ctx, heartbeat, observation); err != nil {
			return panelFailure(err)
		}
	}

	return nil
}

// Run captures and delivers usage concurrently with configuration polling.
// Abnormal-exit gap detection and CLI wiring remain separate work.
func Run(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machineID string, queue *usagequeue.Queue) (result error) {
	return runWithTimings(ctx, panel, reporter, fleet, machineID, queue, DefaultTimings())
}
func runWithTimings(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machineID string, queue *usagequeue.Queue, timings Timings) (result error) {
	if err := timings.Validate(); err != nil {
		return err
	}
	ctx, cancel := context.WithCancelCause(ctx)
	deliveryDone := make(chan struct{})
	go func() {
		defer close(deliveryDone)
		cancel(deliverWithInterval(ctx, panel, queue, timings.UsageFlush))
	}()
	defer func() { cancel(context.Canceled); <-deliveryDone }()
	defer func() {
		if queue != nil && fleet.State().CoreState == "running" {
			result = errors.Join(result, Capture(fleet, queue), queue.RecordGap("shutdown_tail"))
		}
		if err := fleet.Close(); err != nil {
			result = errors.Join(result, err)
		}
	}()
	backoff := 60 * time.Second
	for {
		if err := ctx.Err(); err != nil {
			return context.Cause(ctx)
		}
		err := syncOnce(ctx, panel, reporter, fleet, machineID, queue)
		delay := timings.Sync
		if err != nil {
			if ctx.Err() != nil {
				return context.Cause(ctx)
			}
			var requestError *control.RequestError
			if !errors.Is(err, core.ErrCertificateUnavailable) {
				if !errors.As(err, &requestError) || !requestError.Retryable {
					return err
				}
				delay = backoff
				backoff = min(backoff*2, 5*time.Minute)
			}
		} else {
			backoff = 60 * time.Second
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
