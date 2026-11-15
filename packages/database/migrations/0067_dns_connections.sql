CREATE TABLE dns_connections (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider='cloudflare'),
 zone_id TEXT NOT NULL,
 zone_name TEXT NOT NULL,
 names TEXT NOT NULL CHECK(json_valid(names) AND json_type(names)='array'),
 revision INTEGER NOT NULL CHECK(revision>0),
 status TEXT NOT NULL CHECK(status IN ('active','revoked')),
 token_sealed TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((status='active' AND token_sealed IS NOT NULL) OR (status='revoked' AND token_sealed IS NULL))
);
--> statement-breakpoint
CREATE INDEX dns_connections_owner ON dns_connections(owner_id,id);
--> statement-breakpoint
CREATE TABLE operation_receipts_v11 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source','subscription','machine','machine_enrollment','node','recipe','subscription_link','subscription_restore','subscription_generation','dns_connection','dns_connection_revocation')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO operation_receipts_v11 SELECT * FROM operation_receipts;
--> statement-breakpoint
DROP TABLE operation_receipts;
--> statement-breakpoint
ALTER TABLE operation_receipts_v11 RENAME TO operation_receipts;
--> statement-breakpoint
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
