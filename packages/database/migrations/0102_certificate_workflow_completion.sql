ALTER TABLE certificate_tasks ADD COLUMN completed_at INTEGER;
--> statement-breakpoint
DROP INDEX certificate_task_active_node;
--> statement-breakpoint
DROP INDEX certificate_task_active_name;
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_node ON certificate_tasks(node_id) WHERE state<>'cancelled' AND completed_at IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_name ON certificate_tasks(server_name) WHERE state<>'cancelled' AND completed_at IS NULL;
--> statement-breakpoint
CREATE TRIGGER certificate_task_completion BEFORE UPDATE OF completed_at ON certificate_tasks
WHEN (OLD.completed_at IS NOT NULL AND NEW.completed_at IS NOT OLD.completed_at)
 OR (NEW.completed_at IS NOT NULL AND (NEW.state<>'csr_ready'
 OR NOT EXISTS(SELECT 1 FROM certificate_workflows w JOIN certificate_receipts r ON r.request_id=w.request_id JOIN certificate_issuance_operations i ON i.request_id=w.request_id WHERE w.request_id=NEW.id AND w.state='completed' AND i.state='issued')
 OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.id AND x.state NOT IN ('cleaned','not_required'))))
BEGIN SELECT RAISE(ABORT,'certificate completion requires confirmed workflow result and DNS cleanup'); END;
