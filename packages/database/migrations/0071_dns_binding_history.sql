CREATE TABLE node_domain_binding_history (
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
 reason TEXT NOT NULL CHECK(reason='node_archived')
);
--> statement-breakpoint
CREATE INDEX node_domain_binding_history_node ON node_domain_binding_history(node_id,detached_at DESC,operation_id DESC);
--> statement-breakpoint
INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason)
SELECT b.operation_id,b.node_id,b.owner_id,b.connection_id,b.zone_id,b.name,b.records,b.revision,b.created_at,COALESCE(unixepoch(n.archived_at),unixepoch()),'node_archived'
FROM node_domain_bindings b JOIN node_instances n ON n.id=b.node_id WHERE n.archived_at IS NOT NULL;
--> statement-breakpoint
DELETE FROM node_domain_bindings WHERE operation_id IN (SELECT operation_id FROM node_domain_binding_history);
--> statement-breakpoint
CREATE TRIGGER node_domain_binding_history_immutable BEFORE UPDATE ON node_domain_binding_history BEGIN SELECT RAISE(ABORT,'immutable DNS binding history'); END;
