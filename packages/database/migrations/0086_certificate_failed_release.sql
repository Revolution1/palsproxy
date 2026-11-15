-- Only a verified terminal authorization failure with completed TXT cleanup may
-- release a submitted order's node/name reservation. Unknown outcomes remain held.
DROP TRIGGER certificate_task_pending_order;
--> statement-breakpoint
CREATE TRIGGER certificate_task_pending_order BEFORE UPDATE OF state ON certificate_tasks
WHEN NEW.state='cancelled' AND OLD.state<>'cancelled'
 AND EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=OLD.id AND o.state<>'prepared')
 AND NOT EXISTS(
  SELECT 1 FROM certificate_orders o JOIN certificate_challenge_operations h ON h.request_id=o.request_id
   JOIN certificate_txt_operations x ON x.request_id=o.request_id
  WHERE o.request_id=OLD.id AND o.state='order_known' AND h.state='authorization_failed'
   AND h.failure_receipt_json IS NOT NULL AND x.state IN ('cleaned','not_required')
   AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=o.request_id)
 )
BEGIN SELECT RAISE(ABORT,'certificate order requires reconciliation'); END;
