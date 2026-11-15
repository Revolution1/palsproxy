CREATE TABLE operation_receipts (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
CREATE INDEX invitations_creator ON invitations(created_by,id);
CREATE INDEX audit_actor_cursor ON audit_events(actor_id,id);
