package usagequeue

import (
	"context"
	"errors"
)

// DeliverOne retains the exact stored batch until the authenticated sender
// returns its ID. A response lost after server commit is safely retried with
// the same batch ID; the receiving service must deduplicate it.
// One delivery loop should own a Queue. Concurrent senders are not needed.
func (q *Queue) DeliverOne(ctx context.Context, send func(context.Context, Batch) (string, error)) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	batch, err := q.claimNext()
	if err != nil || batch == nil {
		return false, err
	}
	if send == nil {
		return false, errors.New("usage sender is unavailable")
	}
	id, err := send(ctx, *batch)
	if err != nil {
		return false, err
	}
	if id != batch.ID {
		return false, errors.New("usage acknowledgement does not match batch")
	}
	if err := q.Ack(batch.ID); err != nil {
		return false, err
	}
	return true, nil
}
