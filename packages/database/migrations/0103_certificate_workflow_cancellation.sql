ALTER TABLE certificate_workflows ADD COLUMN cancel_requested_at INTEGER;
--> statement-breakpoint
ALTER TABLE certificate_workflows ADD COLUMN cleanup_until INTEGER;
--> statement-breakpoint
CREATE TRIGGER certificate_workflow_cancellation_pins BEFORE UPDATE ON certificate_workflows
WHEN OLD.cancel_requested_at IS NOT NULL AND (NEW.cancel_requested_at IS NOT OLD.cancel_requested_at OR NEW.cleanup_until IS NOT OLD.cleanup_until)
BEGIN SELECT RAISE(ABORT,'certificate cancellation pins are immutable'); END;
--> statement-breakpoint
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
 AND NOT EXISTS(
  SELECT 1 FROM certificate_workflows w WHERE w.request_id=OLD.id AND w.state='cancel_requested'
   AND w.stage='cleanup' AND w.cleanup_until>unixepoch() AND w.lease_token IS NOT NULL AND w.lease_until>unixepoch()
   AND NOT EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=w.request_id AND state='submitted')
   AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state NOT IN ('prepared','cleaned','not_required'))
   AND NOT EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=w.request_id AND state IN ('submitted','accepted'))
   AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=w.request_id AND state='submitted')
   AND NOT EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=w.request_id)
 )
BEGIN SELECT RAISE(ABORT,'certificate order requires reconciliation'); END;
