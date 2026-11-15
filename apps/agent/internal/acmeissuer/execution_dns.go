package acmeissuer

import "context"

// OrderDNSReceipt ties fresh CA evidence to an already retained order. It is
// not authority to mutate DNS or accept a challenge.
type OrderDNSReceipt struct {
	OrderReceipt
	Proof DNSProof `json:"proof"`
}

// ReadOrderDNS never accepts a caller-supplied order URL. The durable claim
// determines the order, and the original account must still be valid at the CA.
func (s *AccountStore) ReadOrderDNS(ctx context.Context, input CreateClaim) (OrderDNSReceipt, error) {
	receipt, err := s.LookupOrder(ctx, input)
	if err != nil {
		return OrderDNSReceipt{}, err
	}
	if receipt.State != "order_known" {
		return OrderDNSReceipt{}, ErrExecutionConflict
	}
	orders, err := s.BoundOrders(ctx, receipt.AccountURL, receipt.AccountKeySHA256)
	if err != nil {
		return OrderDNSReceipt{}, err
	}
	proof, err := orders.ReadDNS(ctx, input.Intent, receipt.OrderURL)
	if err != nil {
		return OrderDNSReceipt{}, err
	}
	return OrderDNSReceipt{OrderReceipt: receipt, Proof: proof}, nil
}
