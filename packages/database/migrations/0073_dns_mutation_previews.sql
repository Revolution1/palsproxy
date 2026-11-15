CREATE TABLE node_dns_mutation_previews (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 id TEXT NOT NULL UNIQUE,
 binding_operation_id TEXT NOT NULL REFERENCES dns_operations(id),
 binding_revision INTEGER NOT NULL CHECK(binding_revision>0),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision INTEGER NOT NULL CHECK(connection_revision>0),
 started_at TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 preview TEXT NOT NULL CHECK(json_valid(preview)),
 intent TEXT NOT NULL CHECK(json_valid(intent)),
 authority_fingerprint TEXT,
 records_fingerprint TEXT
);
