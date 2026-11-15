-- Preparation only. No CA order may be sent by these states.
CREATE TABLE certificate_tasks (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision INTEGER NOT NULL CHECK(connection_revision>0),
 server_name TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='staging'),
 creator_key_hash TEXT,
 state TEXT NOT NULL CHECK(state IN ('awaiting_csr','csr_ready','cancelled')),
 revision INTEGER NOT NULL CHECK(revision>0),
 csr_pem TEXT,
 csr_sha256 TEXT,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 updated_at INTEGER NOT NULL,
 CHECK((csr_pem IS NULL AND csr_sha256 IS NULL AND state<>'csr_ready') OR (csr_pem IS NOT NULL AND csr_sha256 IS NOT NULL AND length(csr_sha256)=64 AND state<>'awaiting_csr'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_node ON certificate_tasks(node_id) WHERE state<>'cancelled';
--> statement-breakpoint
CREATE UNIQUE INDEX certificate_task_active_name ON certificate_tasks(server_name) WHERE state<>'cancelled';
--> statement-breakpoint
CREATE INDEX certificate_task_owner ON certificate_tasks(owner_id,id);
--> statement-breakpoint
CREATE TRIGGER certificate_tasks_immutable BEFORE UPDATE ON certificate_tasks
WHEN NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.machine_id<>OLD.machine_id OR NEW.node_id<>OLD.node_id OR NEW.node_revision<>OLD.node_revision
 OR NEW.connection_id<>OLD.connection_id OR NEW.connection_revision<>OLD.connection_revision OR NEW.server_name<>OLD.server_name OR NEW.environment<>OLD.environment
 OR NEW.creator_key_hash IS NOT OLD.creator_key_hash OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
 OR (OLD.state='cancelled' AND NEW.state<>'cancelled') OR (OLD.state='csr_ready' AND NEW.state='awaiting_csr')
 OR (OLD.csr_sha256 IS NOT NULL AND (NEW.csr_sha256 IS NOT OLD.csr_sha256 OR NEW.csr_pem IS NOT OLD.csr_pem))
BEGIN SELECT RAISE(ABORT,'certificate task intent is immutable'); END;
