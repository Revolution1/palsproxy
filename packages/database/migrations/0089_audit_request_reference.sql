ALTER TABLE audit_events ADD COLUMN request_id TEXT;
CREATE INDEX audit_events_actor_time ON audit_events(actor_id,created_at DESC,id DESC);
