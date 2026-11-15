CREATE TABLE storage_retention_policy(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 1,enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)),budget_bytes INTEGER NOT NULL DEFAULT 500000000 CHECK(budget_bytes BETWEEN 1000000 AND 10000000000),high_percent INTEGER NOT NULL DEFAULT 80 CHECK(high_percent BETWEEN 20 AND 95),low_percent INTEGER NOT NULL DEFAULT 60 CHECK(low_percent>=10 AND low_percent<=high_percent-5),minimum_days INTEGER NOT NULL DEFAULT 8 CHECK(minimum_days BETWEEN 8 AND 365));
--> statement-breakpoint
INSERT INTO storage_retention_policy(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE storage_retention_state(id INTEGER PRIMARY KEY CHECK(id=1),active INTEGER NOT NULL DEFAULT 0,last_run_slot INTEGER NOT NULL DEFAULT -1,lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0,policy_revision INTEGER,protected_from TEXT,status TEXT NOT NULL DEFAULT 'idle',last_compacted_rows INTEGER NOT NULL DEFAULT 0,last_run_at TEXT,scan_received_at TEXT,scan_machine_id TEXT,scan_batch_id TEXT);
--> statement-breakpoint
INSERT INTO storage_retention_state(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE usage_history_boundaries(machine_id TEXT NOT NULL,node_id TEXT NOT NULL,removed_through TEXT NOT NULL,PRIMARY KEY(machine_id,node_id),FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id)) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX usage_detail_retention ON node_usage_batches(received_at,machine_id,batch_id);
--> statement-breakpoint
CREATE TABLE node_usage_receipts(machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,batch_id TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),PRIMARY KEY(machine_id,batch_id)) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER usage_receipt_tombstone_immutable BEFORE UPDATE ON node_usage_receipts BEGIN SELECT RAISE(ABORT,'immutable compact usage receipt'); END;
--> statement-breakpoint
CREATE TRIGGER usage_receipt_tombstone_keep BEFORE DELETE ON node_usage_receipts WHEN EXISTS(SELECT 1 FROM machines WHERE id=OLD.machine_id) BEGIN SELECT RAISE(ABORT,'compact usage receipt is retained'); END;
--> statement-breakpoint
CREATE TRIGGER usage_detail_retention_guard BEFORE DELETE ON node_usage_batches WHEN NOT EXISTS(
 SELECT 1 FROM storage_retention_state s JOIN storage_retention_policy p ON p.id=s.id WHERE s.id=1 AND s.active=1 AND s.lease_token IS NOT NULL AND s.policy_revision=p.revision AND p.enabled=1 AND OLD.received_at<s.protected_from AND OLD.sample_order<(substr(s.protected_from,1,23)||'000000Z')
 AND EXISTS(SELECT 1 FROM node_usage_receipts r WHERE r.machine_id=OLD.machine_id AND r.batch_id=OLD.batch_id AND r.payload_hash=OLD.payload_hash)
 AND OLD.batch_id<>(SELECT batch_id FROM node_usage_batches WHERE machine_id=OLD.machine_id AND node_id=OLD.node_id AND epoch=OLD.epoch AND delta_payload IS NOT NULL ORDER BY sample_order DESC,batch_id DESC LIMIT 1)) BEGIN SELECT RAISE(ABORT,'protected usage receipt'); END;
