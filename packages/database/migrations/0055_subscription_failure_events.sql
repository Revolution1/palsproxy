-- Failure metadata reuses the audit timeline. Configuration snapshots remain success-only.
ALTER TABLE audit_events ADD COLUMN error_code TEXT;
CREATE INDEX audit_resource_time ON audit_events(resource_id,actor_id,created_at DESC,id DESC);
