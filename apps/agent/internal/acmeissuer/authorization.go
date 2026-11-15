package acmeissuer

import (
	"context"
	"time"

	"golang.org/x/crypto/acme"
	"palsproxy/agent/internal/certrequest"
)

type AuthorizationObservation struct {
	certrequest.Intent
	OrderURL               string `json:"order_url"`
	AuthorizationURL       string `json:"authorization_url"`
	OrderState             string `json:"order_state"`
	AuthorizationState     string `json:"authorization_state"`
	OrderExpiresAt         int64  `json:"order_expires_at,omitempty"`
	AuthorizationExpiresAt int64  `json:"authorization_expires_at,omitempty"`
	ObservedAt             int64  `json:"observed_at"`
	State                  string `json:"state"`
	Reason                 string `json:"reason,omitempty"`
}

func (o *Orders) ObserveAuthorization(ctx context.Context, intent certrequest.Intent, orderURL string) (AuthorizationObservation, error) {
	order, auth, err := o.readAuthorization(ctx, intent, orderURL)
	if err != nil {
		return AuthorizationObservation{}, err
	}
	switch auth.Status {
	case acme.StatusPending, acme.StatusValid, acme.StatusInvalid, acme.StatusDeactivated, acme.StatusExpired, acme.StatusRevoked:
	default:
		return AuthorizationObservation{}, ErrAuthorization
	}
	result := AuthorizationObservation{Intent: intent, OrderURL: orderURL, AuthorizationURL: auth.URI, OrderState: order.Status, AuthorizationState: auth.Status, ObservedAt: time.Now().Unix(), State: "pending"}
	if !order.Expires.IsZero() {
		result.OrderExpiresAt = order.Expires.Unix()
	}
	if !auth.Expires.IsZero() {
		result.AuthorizationExpiresAt = auth.Expires.Unix()
	}
	switch {
	case order.Status == acme.StatusInvalid:
		result.Reason = "order_invalid"
	case result.OrderExpiresAt != 0 && result.OrderExpiresAt <= result.ObservedAt:
		result.Reason = "order_expired"
	case auth.Status == acme.StatusInvalid:
		result.Reason = "authorization_invalid"
	case auth.Status == acme.StatusRevoked:
		result.Reason = "authorization_revoked"
	case auth.Status == acme.StatusDeactivated:
		result.Reason = "authorization_deactivated"
	case auth.Status == acme.StatusExpired || (result.AuthorizationExpiresAt != 0 && result.AuthorizationExpiresAt <= result.ObservedAt):
		result.Reason = "authorization_expired"
	}
	if result.Reason != "" {
		result.State = "failed"
	} else if auth.Status == acme.StatusValid {
		result.State = "valid"
	}
	return result, nil
}

type AuthorizationReceipt struct {
	OrderReceipt
	Authorization AuthorizationObservation `json:"authorization"`
}

func (s *AccountStore) ObserveOrderAuthorization(ctx context.Context, input CreateClaim) (AuthorizationReceipt, error) {
	receipt, err := s.LookupOrder(ctx, input)
	if err != nil {
		return AuthorizationReceipt{}, err
	}
	if receipt.State != "order_known" {
		return AuthorizationReceipt{}, ErrExecutionConflict
	}
	orders, err := s.BoundOrders(ctx, receipt.AccountURL, receipt.AccountKeySHA256)
	if err != nil {
		return AuthorizationReceipt{}, err
	}
	observation, err := orders.ObserveAuthorization(ctx, input.Intent, receipt.OrderURL)
	if err != nil {
		return AuthorizationReceipt{}, err
	}
	return AuthorizationReceipt{OrderReceipt: receipt, Authorization: observation}, nil
}
