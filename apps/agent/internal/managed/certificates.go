package managed

import (
	"context"
	"crypto/x509"
	"errors"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
	"palsproxy/agent/internal/core"
	"palsproxy/agent/internal/usagequeue"
)

// CertificatePreparation describes only local request preparation, never issuance.
// No untrusted payloads, names, request IDs, keys or raw errors enter reports.
type CertificatePreparation struct {
	State     string
	Received  int
	Cached    int
	Submitted int
	Skipped   int
	Failed    int
}

func PrepareCertificates(ctx context.Context, panel *control.Panel, store *certrequest.Store, machine string) (CertificatePreparation, error) {
	result := CertificatePreparation{State: "poll_failed"}
	if store == nil {
		return CertificatePreparation{State: "storage_failed"}, errors.New("certificate request store is required")
	}
	tasks, err := panel.CertificateRequests(ctx, machine)
	if err != nil {
		return result, err
	}
	if len(tasks) == 0 {
		return CertificatePreparation{State: "idle"}, nil
	}
	result.State = "configuration_failed"
	snapshot, err := panel.Configuration(ctx, machine)
	if err != nil {
		return result, err
	}
	var storageError error
	for _, task := range tasks {
		current := false
		for _, node := range snapshot.Nodes {
			if node.ID == task.NodeID && node.Revision == task.NodeRevision && node.Settings.ServerName == task.ServerName {
				current = true
				break
			}
		}
		if !current {
			result.Skipped++
			continue
		}
		if err := ctx.Err(); err != nil {
			return result, err
		}
		public, err := store.Prepare(task)
		if err != nil {
			result.State = "storage_failed"
			result.Failed++
			storageError = err
			continue
		}
		if err := panel.SendCertificateRequest(ctx, public); err != nil {
			var requestError *control.RequestError
			if errors.As(err, &requestError) && (requestError.Status == 404 || requestError.Status == 409) {
				result.Skipped++
				continue
			}
			result.State = "submission_failed"
			return result, err
		}
		result.Submitted++
	}
	if storageError != nil {
		result.State = "storage_failed"
		return result, storageError
	}
	result.State = "prepared"
	if result.Skipped > 0 {
		result.State = "waiting_for_current_tasks"
	}
	return result, nil
}

// A separate loop keeps slow certificate preparation out of heartbeat and usage
// delivery. Non-auth failures back off without stopping valid proxy listeners.
func prepareCertificateLoop(ctx context.Context, panel *control.Panel, store *certrequest.Store, machine string, report func(CertificatePreparation), interval, maxBackoff time.Duration) error {
	return certificateLoop(ctx, panel, store, machine, report, interval, maxBackoff, nil)
}
func certificateLoop(ctx context.Context, panel *control.Panel, store *certrequest.Store, machine string, report func(CertificatePreparation), interval, maxBackoff time.Duration, roots *x509.CertPool) error {
	delay := interval
	var previous CertificatePreparation
	reported := false
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		round, cancel := context.WithTimeout(ctx, 30*time.Second)
		status, err := PrepareCertificates(round, panel, store, machine)
		var authError *control.RequestError
		fatal := errors.As(err, &authError) && (authError.Status == 401 || authError.Status == 403)
		if roots != nil && !fatal {
			received, receiveErr := ReceivePendingCertificates(round, panel, store, machine, roots)
			status.Received = received.Received
			status.Cached = received.Cached
			status.Skipped += received.Skipped
			status.Failed += received.Failed
			if receiveErr != nil {
				status.State = "receive_failed"
				var denied *control.RequestError
				if errors.As(receiveErr, &denied) && (denied.Status == 401 || denied.Status == 403) {
					err = receiveErr
				} else {
					err = errors.Join(err, receiveErr)
				}
			} else if err == nil && (received.Received > 0 || received.Cached > 0) {
				status.State = "awaiting_deployment"
			}
		}
		cancel()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if report != nil && (!reported || previous != status) {
			report(status)
			previous = status
			reported = true
		}
		if err != nil {
			var requestError *control.RequestError
			if errors.As(err, &requestError) && (requestError.Status == 401 || requestError.Status == 403) {
				return err
			}
			delay = min(max(delay*2, interval), maxBackoff)
		} else {
			delay = interval
		}
		wake := panel.CertificateWake()
		if err != nil {
			wake = nil
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		case <-wake:
			timer.Stop()
		}
	}
}

// RunWithCertificates shares shutdown with managed operation while keeping
// certificate request retries independent of proxy configuration and usage.
func RunWithCertificates(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machine string, queue *usagequeue.Queue, store *certrequest.Store, report func(CertificatePreparation)) error {
	return RunWithCertificateTrust(ctx, panel, reporter, fleet, machine, queue, store, report, nil)
}

// Explicit roots enable reception; nil keeps the established preparation-only mode.
func RunWithCertificateTrust(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machine string, queue *usagequeue.Queue, store *certrequest.Store, report func(CertificatePreparation), roots *x509.CertPool) error {
	return RunWithTimings(ctx, panel, reporter, fleet, machine, queue, store, report, roots, DefaultTimings())
}
func RunWithTimings(ctx context.Context, panel *control.Panel, reporter *control.Reporter, fleet *core.Fleet, machine string, queue *usagequeue.Queue, store *certrequest.Store, report func(CertificatePreparation), roots *x509.CertPool, timings Timings) error {
	if err := timings.Validate(); err != nil {
		return err
	}
	if roots != nil {
		roots = roots.Clone()
	}
	if store == nil {
		return errors.New("certificate request store is required")
	}
	ctx, cancel := context.WithCancelCause(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		if err := certificateLoop(ctx, panel, store, machine, report, timings.Certificates, 5*time.Minute, roots); err != nil && ctx.Err() == nil {
			cancel(err)
		}
	}()
	err := runWithTimings(ctx, panel, reporter, fleet, machine, queue, timings)
	cancel(err)
	<-done
	return err
}
