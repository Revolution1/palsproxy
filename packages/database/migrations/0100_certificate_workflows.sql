CREATE TABLE certificate_workflows (
 request_id TEXT PRIMARY KEY REFERENCES certificate_tasks(id),
 submitter_kind TEXT NOT NULL CHECK(submitter_kind IN ('session','key')),
 issuer_origin TEXT NOT NULL,
 issuer_id TEXT NOT NULL,
 account_url TEXT NOT NULL,
 account_key_sha256 TEXT NOT NULL,
 deploy INTEGER NOT NULL CHECK(deploy IN (0,1)),
 state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','attention','cancel_requested','completed','cancelled','failed')),
 stage TEXT NOT NULL DEFAULT 'preparing' CHECK(stage IN ('preparing','order','dns','challenge','issuance','delivery','loading','cleanup')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 deadline INTEGER NOT NULL,
 next_run_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token TEXT,
 lease_until INTEGER,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((lease_token IS NULL)=(lease_until IS NULL)),
 CHECK(deadline>created_at)
);
--> statement-breakpoint
CREATE INDEX certificate_workflows_due ON certificate_workflows(state,next_run_at,lease_until);
--> statement-breakpoint
CREATE TRIGGER certificate_workflow_pins_immutable BEFORE UPDATE ON certificate_workflows
WHEN NEW.request_id IS NOT OLD.request_id OR NEW.submitter_kind IS NOT OLD.submitter_kind
 OR NEW.issuer_origin IS NOT OLD.issuer_origin OR NEW.issuer_id IS NOT OLD.issuer_id
 OR NEW.account_url IS NOT OLD.account_url OR NEW.account_key_sha256 IS NOT OLD.account_key_sha256
 OR NEW.deploy IS NOT OLD.deploy OR NEW.deadline IS NOT OLD.deadline OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT,'certificate workflow pins are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_workflow_task_cancelled AFTER UPDATE OF state ON certificate_tasks
WHEN NEW.state='cancelled'
BEGIN
 UPDATE certificate_workflows SET state='cancelled',lease_token=NULL,lease_until=NULL,revision=revision+1,updated_at=unixepoch()
 WHERE request_id=NEW.id AND state IN ('active','attention','cancel_requested');
END;
