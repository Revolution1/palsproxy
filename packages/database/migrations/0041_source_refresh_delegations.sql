ALTER TABLE members ADD COLUMN source_refresh_epoch INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE source_refresh_schedules (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 owner_epoch INTEGER NOT NULL CHECK(owner_epoch>=0),
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>0),
 interval_seconds INTEGER NOT NULL CHECK(interval_seconds IN (3600,21600,43200,86400)),
 status TEXT NOT NULL CHECK(status IN ('active','disabled','blocked')),
 delegate_key_id TEXT REFERENCES api_keys(id),
 delegate_key_hash TEXT,
 next_run_at INTEGER,
 last_attempt_at INTEGER,
 consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK(consecutive_failures BETWEEN 0 AND 16),
 blocked_reason TEXT,
 updated_at INTEGER NOT NULL,
 CHECK((delegate_key_id IS NULL)=(delegate_key_hash IS NULL)),
 CHECK(status='active' OR next_run_at IS NULL)
);
--> statement-breakpoint
CREATE INDEX source_refresh_due ON source_refresh_schedules(status,next_run_at,source_id);
--> statement-breakpoint
CREATE INDEX source_refresh_owner ON source_refresh_schedules(owner_id);
--> statement-breakpoint
CREATE INDEX source_refresh_key ON source_refresh_schedules(delegate_key_id);
--> statement-breakpoint
CREATE TRIGGER source_refresh_member_revoked AFTER UPDATE OF status ON members
WHEN OLD.status='active' AND NEW.status<>'active'
BEGIN
 UPDATE members SET source_refresh_epoch=source_refresh_epoch+1 WHERE id=NEW.id;
 UPDATE source_refresh_schedules
 SET status='blocked',generation=generation+1,next_run_at=NULL,
     blocked_reason='owner_inactive',updated_at=CAST(strftime('%s','now') AS INTEGER)
 WHERE owner_id=NEW.id AND status='active';
END;
--> statement-breakpoint
CREATE TRIGGER source_refresh_key_revoked
AFTER UPDATE OF revoked_at,expires_at,scopes,resource_policy,token_hash ON api_keys
BEGIN
 UPDATE source_refresh_schedules
 SET status='blocked',generation=generation+1,next_run_at=NULL,
     blocked_reason='delegation_invalid',updated_at=CAST(strftime('%s','now') AS INTEGER)
 WHERE delegate_key_id=NEW.id AND status='active' AND (
   NEW.revoked_at IS NOT NULL OR NEW.expires_at<=CAST(strftime('%s','now') AS INTEGER)
   OR delegate_key_hash<>NEW.token_hash
   OR NOT EXISTS(SELECT 1 FROM json_each(NEW.scopes) WHERE value='sources:write')
   OR NOT EXISTS(SELECT 1 FROM json_each(NEW.resource_policy,'$.sources.existing_ids') WHERE value=source_refresh_schedules.source_id)
 );
END;
