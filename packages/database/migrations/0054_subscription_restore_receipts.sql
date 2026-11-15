CREATE TABLE operation_receipts_v9 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source','subscription','machine','machine_enrollment','node','recipe','subscription_link','subscription_restore')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
INSERT INTO operation_receipts_v9 SELECT * FROM operation_receipts;
DROP TABLE operation_receipts;
ALTER TABLE operation_receipts_v9 RENAME TO operation_receipts;
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
