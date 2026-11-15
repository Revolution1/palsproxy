CREATE TABLE node_domain_binding_history_v2 (
 operation_id TEXT PRIMARY KEY REFERENCES dns_operations(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 records TEXT NOT NULL CHECK(json_valid(records) AND json_type(records)='array'),
 revision INTEGER NOT NULL CHECK(revision>0),
 created_at INTEGER NOT NULL,
 detached_at INTEGER NOT NULL,
 reason TEXT NOT NULL CHECK(reason IN ('node_archived','manual'))
);

--> statement-breakpoint
INSERT INTO node_domain_binding_history_v2 SELECT * FROM node_domain_binding_history;
--> statement-breakpoint
DROP TABLE node_domain_binding_history;
--> statement-breakpoint
ALTER TABLE node_domain_binding_history_v2 RENAME TO node_domain_binding_history;
--> statement-breakpoint
CREATE INDEX node_domain_binding_history_node ON node_domain_binding_history(node_id,detached_at DESC,operation_id DESC);
--> statement-breakpoint
CREATE TRIGGER node_domain_binding_history_immutable BEFORE UPDATE ON node_domain_binding_history BEGIN SELECT RAISE(ABORT,'immutable DNS binding history'); END;
--> statement-breakpoint
CREATE TABLE operation_receipts_v13 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source','subscription','machine','machine_enrollment','node','recipe','subscription_link','subscription_restore','subscription_generation','dns_connection','dns_connection_revocation','dns_operation','dns_binding')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO operation_receipts_v13 SELECT * FROM operation_receipts;
--> statement-breakpoint
DROP TABLE operation_receipts;
--> statement-breakpoint
ALTER TABLE operation_receipts_v13 RENAME TO operation_receipts;
--> statement-breakpoint
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
