CREATE TABLE node_dns_observations (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 started_at TEXT NOT NULL,
 observation TEXT NOT NULL CHECK(json_valid(observation))
);
