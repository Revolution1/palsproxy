-- Preserve all task IDs, child foreign keys, indexes and authorization triggers.
-- D1 keeps foreign keys enabled; defer checks only for this migration.
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
DROP TRIGGER certificate_tasks_immutable;
--> statement-breakpoint
DROP TRIGGER certificate_orders_initial;
--> statement-breakpoint
DROP TRIGGER certificate_dns_preparations_initial;
--> statement-breakpoint
DROP TRIGGER certificate_txt_initial;
--> statement-breakpoint
DROP TRIGGER certificate_deployment_original;
--> statement-breakpoint
DROP TRIGGER certificate_workflow_task_cancelled;
--> statement-breakpoint
DROP TRIGGER certificate_task_completion;
--> statement-breakpoint
DROP TRIGGER certificate_task_pending_order;
--> statement-breakpoint
DROP TRIGGER certificate_renewal_task_pins;
--> statement-breakpoint
DROP TRIGGER certificate_renewal_dns_changed;
--> statement-breakpoint
CREATE TABLE certificate_tasks_saved AS SELECT * FROM certificate_tasks;
--> statement-breakpoint
DROP TABLE certificate_tasks;
--> statement-breakpoint
CREATE TABLE certificate_tasks (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision INTEGER NOT NULL CHECK(connection_revision>0),
 server_name TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('staging','production')),
 creator_key_hash TEXT,
 state TEXT NOT NULL CHECK(state IN ('awaiting_csr','csr_ready','cancelled')),
 revision INTEGER NOT NULL CHECK(revision>0),
 csr_pem TEXT,
 csr_sha256 TEXT,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 updated_at INTEGER NOT NULL, completed_at INTEGER, renewal_node_id TEXT REFERENCES certificate_renewal_policies(node_id), renewal_revision INTEGER,
 CHECK((csr_pem IS NULL AND csr_sha256 IS NULL AND state<>'csr_ready') OR (csr_pem IS NOT NULL AND csr_sha256 IS NOT NULL AND length(csr_sha256)=64 AND state<>'awaiting_csr'))
);
--> statement-breakpoint
INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,csr_pem,csr_sha256,created_at,expires_at,updated_at,completed_at,renewal_node_id,renewal_revision) SELECT id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,csr_pem,csr_sha256,created_at,expires_at,updated_at,completed_at,renewal_node_id,renewal_revision FROM certificate_tasks_saved;
--> statement-breakpoint
DROP TABLE certificate_tasks_saved;
--> statement-breakpoint
CREATE INDEX certificate_task_owner ON certificate_tasks(owner_id,id);
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_node ON certificate_tasks(node_id) WHERE state<>'cancelled' AND completed_at IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_name ON certificate_tasks(server_name) WHERE state<>'cancelled' AND completed_at IS NULL;
--> statement-breakpoint
CREATE TRIGGER certificate_tasks_immutable BEFORE UPDATE ON certificate_tasks
WHEN NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.machine_id<>OLD.machine_id OR NEW.node_id<>OLD.node_id OR NEW.node_revision<>OLD.node_revision
 OR NEW.connection_id<>OLD.connection_id OR NEW.connection_revision<>OLD.connection_revision OR NEW.server_name<>OLD.server_name OR NEW.environment<>OLD.environment
 OR NEW.creator_key_hash IS NOT OLD.creator_key_hash OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
 OR (OLD.state='cancelled' AND NEW.state<>'cancelled') OR (OLD.state='csr_ready' AND NEW.state='awaiting_csr')
 OR (OLD.csr_sha256 IS NOT NULL AND (NEW.csr_sha256 IS NOT OLD.csr_sha256 OR NEW.csr_pem IS NOT OLD.csr_pem))
BEGIN SELECT RAISE(ABORT,'certificate task intent is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_orders_initial BEFORE INSERT ON certificate_orders
WHEN NEW.state<>'prepared' OR NOT EXISTS(SELECT 1 FROM certificate_tasks c WHERE c.id=NEW.request_id AND c.state='csr_ready' AND c.csr_sha256=NEW.csr_sha256)
BEGIN SELECT RAISE(ABORT,'certificate order requires prepared CSR'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_dns_preparations_initial BEFORE INSERT ON certificate_dns_preparations
WHEN NOT EXISTS (
 SELECT 1 FROM certificate_orders o JOIN certificate_tasks c ON c.id=o.request_id
 WHERE o.request_id=NEW.request_id AND o.state='order_known' AND c.state='csr_ready'
 AND json_extract(NEW.receipt_json,'$.request_id')=o.request_id
 AND json_extract(NEW.receipt_json,'$.claim_id')=o.claim_id
 AND json_extract(NEW.receipt_json,'$.issuer_id')=o.issuer_id
 AND json_extract(NEW.receipt_json,'$.issuer_origin')=o.issuer_origin
 AND json_extract(NEW.receipt_json,'$.account_url')=o.account_url
 AND json_extract(NEW.receipt_json,'$.account_key_sha256')=o.account_key_sha256
 AND json_extract(NEW.receipt_json,'$.csr_sha256')=o.csr_sha256
 AND json_extract(NEW.receipt_json,'$.order_url')=o.order_url
 AND json_extract(NEW.receipt_json,'$.proof.request_id')=c.id
 AND json_extract(NEW.receipt_json,'$.proof.machine_id')=c.machine_id
 AND json_extract(NEW.receipt_json,'$.proof.node_id')=c.node_id
 AND json_extract(NEW.receipt_json,'$.proof.node_revision')=c.node_revision
 AND json_extract(NEW.receipt_json,'$.proof.server_name')=c.server_name
 AND json_extract(NEW.receipt_json,'$.proof.order_url')=o.order_url
)
BEGIN SELECT RAISE(ABORT,'certificate DNS preparation requires original order'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_txt_initial BEFORE INSERT ON certificate_txt_operations
WHEN NEW.state<>'prepared' OR NOT EXISTS(
 SELECT 1 FROM certificate_dns_preparations r JOIN certificate_tasks c ON c.id=r.request_id JOIN dns_connections d ON d.id=c.connection_id
 WHERE r.request_id=NEW.request_id AND d.zone_id=NEW.zone_id AND json_extract(r.receipt_json,'$.proof.authorization_state')='pending'
)
BEGIN SELECT RAISE(ABORT,'certificate TXT requires original pending proof'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_deployment_original BEFORE INSERT ON certificate_deployments
WHEN NOT EXISTS(SELECT 1 FROM certificate_tasks t JOIN certificate_receipts r ON r.request_id=t.id WHERE t.id=NEW.request_id AND t.machine_id=NEW.machine_id AND t.node_id=NEW.node_id AND t.node_revision=NEW.node_revision)
BEGIN SELECT RAISE(ABORT,'deployment requires original received certificate'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_workflow_task_cancelled AFTER UPDATE OF state ON certificate_tasks
WHEN NEW.state='cancelled'
BEGIN
 UPDATE certificate_workflows SET state='cancelled',lease_token=NULL,lease_until=NULL,revision=revision+1,updated_at=unixepoch()
 WHERE request_id=NEW.id AND state IN ('active','attention','cancel_requested');
END;
--> statement-breakpoint
CREATE TRIGGER certificate_task_completion BEFORE UPDATE OF completed_at ON certificate_tasks
WHEN (OLD.completed_at IS NOT NULL AND NEW.completed_at IS NOT OLD.completed_at)
 OR (NEW.completed_at IS NOT NULL AND (NEW.state<>'csr_ready'
 OR NOT EXISTS(SELECT 1 FROM certificate_workflows w JOIN certificate_receipts r ON r.request_id=w.request_id JOIN certificate_issuance_operations i ON i.request_id=w.request_id WHERE w.request_id=NEW.id AND w.state='completed' AND i.state='issued')
 OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.id AND x.state NOT IN ('cleaned','not_required'))))
BEGIN SELECT RAISE(ABORT,'certificate completion requires confirmed workflow result and DNS cleanup'); END;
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
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_task_pins BEFORE UPDATE ON certificate_tasks
WHEN NEW.renewal_node_id IS NOT OLD.renewal_node_id OR NEW.renewal_revision IS NOT OLD.renewal_revision
BEGIN SELECT RAISE(ABORT,'certificate renewal task pins are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_dns_changed AFTER UPDATE OF revision,status ON dns_connections
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status
BEGIN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=unixepoch() WHERE state='active' AND base_request_id IN(SELECT id FROM certificate_tasks WHERE connection_id=NEW.id); END;
--> statement-breakpoint
PRAGMA foreign_key_check;
