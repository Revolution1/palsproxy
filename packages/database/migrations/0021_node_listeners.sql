-- Current listener projection. Encrypted version history remains authoritative.
-- Legacy active nodes without a projection prevent new publication until repaired.
CREATE TABLE node_listeners (
 node_id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL,
 address TEXT NOT NULL,
 port INTEGER NOT NULL CHECK(port BETWEEN 1 AND 65535),
 wildcard INTEGER NOT NULL CHECK(wildcard IN (0,1)),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id)
);
CREATE INDEX node_listeners_machine_port ON node_listeners(machine_id,port);
