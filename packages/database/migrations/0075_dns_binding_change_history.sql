CREATE TABLE node_domain_binding_history_v3 (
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
 reason TEXT NOT NULL CHECK(reason IN ('node_archived','manual','updated','deleted'))
);

--> statement-breakpoint
INSERT INTO node_domain_binding_history_v3 SELECT * FROM node_domain_binding_history;
--> statement-breakpoint
DROP TABLE node_domain_binding_history;
--> statement-breakpoint
ALTER TABLE node_domain_binding_history_v3 RENAME TO node_domain_binding_history;
--> statement-breakpoint
CREATE INDEX node_domain_binding_history_node ON node_domain_binding_history(node_id,detached_at DESC,operation_id DESC);
--> statement-breakpoint
CREATE TRIGGER node_domain_binding_history_immutable BEFORE UPDATE ON node_domain_binding_history BEGIN SELECT RAISE(ABORT,'immutable DNS binding history'); END;
