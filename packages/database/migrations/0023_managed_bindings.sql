CREATE TABLE source_managed_nodes (
 source_id TEXT NOT NULL REFERENCES sources(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 PRIMARY KEY(source_id,node_id)
);
--> statement-breakpoint
CREATE INDEX source_managed_nodes_node ON source_managed_nodes(node_id,source_id);
--> statement-breakpoint
CREATE TRIGGER managed_binding_insert BEFORE INSERT ON source_managed_nodes
WHEN NOT EXISTS(SELECT 1 FROM sources s JOIN node_instances n ON n.id=NEW.node_id JOIN machines m ON m.id=n.machine_id WHERE s.id=NEW.source_id AND s.kind='managed' AND s.owner_id=m.owner_id)
 OR (SELECT COUNT(*) FROM source_managed_nodes WHERE source_id=NEW.source_id)>=100
BEGIN SELECT RAISE(ABORT,'invalid managed binding'); END;
--> statement-breakpoint
CREATE TRIGGER managed_binding_update BEFORE UPDATE ON source_managed_nodes
BEGIN SELECT RAISE(ABORT,'replace managed bindings transactionally'); END;
