CREATE TABLE certificate_renewal_policies (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 base_request_id TEXT NOT NULL REFERENCES certificate_tasks(id),
 creator_key_hash TEXT,
 submitter_kind TEXT NOT NULL CHECK(submitter_kind IN ('session','key')),
 state TEXT NOT NULL CHECK(state IN ('active','disabled','attention')),
 revision INTEGER NOT NULL CHECK(revision>0),
 next_run_at INTEGER NOT NULL,
 active_request_id TEXT REFERENCES certificate_tasks(id),
 last_error TEXT CHECK(last_error IN ('authorization_changed','execution_unavailable','renewal_failed')),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE certificate_tasks ADD COLUMN renewal_node_id TEXT REFERENCES certificate_renewal_policies(node_id);
--> statement-breakpoint
ALTER TABLE certificate_tasks ADD COLUMN renewal_revision INTEGER;
--> statement-breakpoint
CREATE INDEX certificate_renewal_due ON certificate_renewal_policies(state,next_run_at);
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_task_pins BEFORE UPDATE ON certificate_tasks
WHEN NEW.renewal_node_id IS NOT OLD.renewal_node_id OR NEW.renewal_revision IS NOT OLD.renewal_revision
BEGIN SELECT RAISE(ABORT,'certificate renewal task pins are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_owner_suspended AFTER UPDATE OF status ON members
WHEN NEW.status<>'active'
BEGIN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=unixepoch() WHERE owner_id=NEW.id AND state='active'; END;
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_dns_changed AFTER UPDATE OF revision,status ON dns_connections
WHEN NEW.revision<>OLD.revision OR NEW.status<>OLD.status
BEGIN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=unixepoch() WHERE state='active' AND base_request_id IN(SELECT id FROM certificate_tasks WHERE connection_id=NEW.id); END;
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_key_revoked AFTER UPDATE OF revoked_at,scopes,resource_policy ON api_keys
WHEN NEW.revoked_at IS NOT OLD.revoked_at OR NEW.scopes IS NOT OLD.scopes OR NEW.resource_policy IS NOT OLD.resource_policy
BEGIN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=unixepoch() WHERE creator_key_hash=NEW.token_hash AND state='active'; END;
