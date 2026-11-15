package managed

import (
	"context"
	"crypto/x509"
	"errors"
	"time"

	"palsproxy/agent/internal/certrequest"
	"palsproxy/agent/internal/control"
)

// ReceiveCertificate saves verified public material for an existing local key.
// It never creates a key, changes a listener, or claims deployment succeeded.
func ReceiveCertificate(ctx context.Context, panel *control.Panel, store *certrequest.Store, intent certrequest.Intent, roots *x509.CertPool) (certrequest.Issued, error) {
	if store == nil || panel == nil {
		return certrequest.Issued{}, errors.New("certificate receiver requires panel and local request store")
	}
	original, err := store.ReadPublic(intent)
	if err != nil {
		return certrequest.Issued{}, err
	}
	receipt, err := panel.FetchIssuedCertificate(ctx, original)
	if err != nil {
		return certrequest.Issued{}, err
	}
	if ctx.Err() != nil {
		return certrequest.Issued{}, ctx.Err()
	}
	return store.AcceptWithEvidence(intent, []byte(receipt.ChainPEM), roots, time.Now(), certrequest.IssuedEvidence{CSRHash: receipt.CSRHash, Fingerprint: receipt.Fingerprint, NotBefore: receipt.NotBefore, NotAfter: receipt.NotAfter})
}

// ReceivePendingCertificates only saves materials for currently active matching
// configuration. Existing verified results need no repeated large downloads.
func ReceivePendingCertificates(ctx context.Context, panel *control.Panel, store *certrequest.Store, machine string, roots *x509.CertPool) (CertificatePreparation, error) {
	result := CertificatePreparation{State: "receive_failed"}
	if roots == nil || store == nil || panel == nil {
		return result, errors.New("explicit certificate receive trust and storage required")
	}
	tasks, err := panel.IssuedCertificateRequests(ctx, machine)
	if err != nil {
		return result, err
	}
	if len(tasks) == 0 {
		result.State = "idle"
		return result, nil
	}
	config, err := panel.Configuration(ctx, machine)
	if err != nil {
		return result, err
	}
	var last error
	for _, task := range tasks {
		if ctx.Err() != nil {
			return result, ctx.Err()
		}
		current := false
		for _, node := range config.Nodes {
			if node.ID == task.NodeID && node.Revision == task.NodeRevision && node.Settings.ServerName == task.ServerName {
				current = true
				break
			}
		}
		if !current {
			result.Skipped++
			continue
		}
		issued, receiveErr := store.Certificate(task, roots, time.Now())
		cached := receiveErr == nil
		if !cached {
			issued, receiveErr = ReceiveCertificate(ctx, panel, store, task, roots)
		}
		if receiveErr == nil {
			receiveErr = panel.SendCertificateReceived(ctx, issued)
		}
		if err := receiveErr; err != nil {
			var requestError *control.RequestError
			if errors.As(err, &requestError) {
				if requestError.Status == 404 || requestError.Status == 409 {
					result.Skipped++
					continue
				}
				// Stop this round on rate limiting, authorization loss or network failures.
				return result, err
			}
			result.Failed++
			last = err
			continue
		}
		if cached {
			result.Cached++
		} else {
			result.Received++
		}
	}
	if last != nil {
		return result, last
	}
	result.State = "received"
	return result, nil
}
