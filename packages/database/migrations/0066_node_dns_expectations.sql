CREATE TABLE node_dns_expectations (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 revision INTEGER NOT NULL CHECK(revision>1),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 ipv4 TEXT NOT NULL CHECK(json_valid(ipv4)),
 ipv6 TEXT NOT NULL CHECK(json_valid(ipv6))
);
