CREATE TABLE operation_receipts_v14 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source','subscription','machine','machine_enrollment','node','recipe','subscription_link','subscription_restore','subscription_generation','dns_connection','dns_connection_revocation','dns_operation','dns_binding','notice')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO operation_receipts_v14 SELECT * FROM operation_receipts;
--> statement-breakpoint
DROP TABLE operation_receipts;
--> statement-breakpoint
ALTER TABLE operation_receipts_v14 RENAME TO operation_receipts;
--> statement-breakpoint
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
