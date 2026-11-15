CREATE TABLE source_node_metadata (
 source_id TEXT NOT NULL REFERENCES sources(id),node_id TEXT NOT NULL,region TEXT,tags JSONB NOT NULL,
 PRIMARY KEY(source_id,node_id)
);
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON source_node_metadata TO service_role;END IF;
END $roles$;
