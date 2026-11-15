-- Rebuild the protocol constraint while retaining IDs, history and bindings.
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
DROP TRIGGER managed_binding_insert;
--> statement-breakpoint
CREATE TABLE node_instances_next (
 id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL REFERENCES machines(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 protocol TEXT NOT NULL CHECK(protocol IN ('trojan','shadowsocks','vmess','vless','http','socks','anytls','hysteria2','tuic','hysteria','mieru','naive')),
 archived_at TEXT,
 created_at TEXT NOT NULL,
 sharing_managed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_managed IN (0,1)),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 UNIQUE(id,machine_id)
);
--> statement-breakpoint
INSERT INTO node_instances_next SELECT id,machine_id,name,protocol,archived_at,created_at,sharing_managed,paused FROM node_instances;
--> statement-breakpoint
DROP TABLE node_instances;
--> statement-breakpoint
ALTER TABLE node_instances_next RENAME TO node_instances;
--> statement-breakpoint
CREATE INDEX node_instances_machine ON node_instances(machine_id,id);
--> statement-breakpoint
CREATE TRIGGER node_machine_immutable BEFORE UPDATE OF machine_id ON node_instances
WHEN NEW.machine_id<>OLD.machine_id BEGIN SELECT RAISE(ABORT,'node machine is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER managed_binding_insert BEFORE INSERT ON source_managed_nodes
WHEN NOT EXISTS(SELECT 1 FROM sources s JOIN node_instances n ON n.id=NEW.node_id JOIN machines m ON m.id=n.machine_id WHERE s.id=NEW.source_id AND s.kind='managed' AND s.owner_id=m.owner_id)
 OR (SELECT COUNT(*) FROM source_managed_nodes WHERE source_id=NEW.source_id)>=100
BEGIN SELECT RAISE(ABORT,'invalid managed binding'); END;
--> statement-breakpoint
-- Validate the rebuilt graph before clearing SQLite's deferred DROP counters.
CREATE TABLE node_protocol_migration_guard (violations INTEGER NOT NULL CHECK(violations=0));
--> statement-breakpoint
INSERT INTO node_protocol_migration_guard SELECT COUNT(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE node_protocol_migration_guard;
--> statement-breakpoint
PRAGMA defer_foreign_keys=OFF;
