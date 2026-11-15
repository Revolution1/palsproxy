-- Stable reservations survive archival, no cascading deletion or name reuse.
CREATE TABLE site_node_dns (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 binding_id TEXT NOT NULL UNIQUE,
 instance_id TEXT NOT NULL,
 zone_id TEXT NOT NULL,
 zone_name TEXT NOT NULL,
 name TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL DEFAULT 'waiting_address' CHECK(state IN ('waiting_address','pending','submitting','unconfirmed','configured','conflict','failed','cleaning','cleaned')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 records TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(records)),
 created_at TEXT NOT NULL
);
ALTER TABLE site_node_dns ADD COLUMN intent TEXT NOT NULL DEFAULT 'null' CHECK(json_valid(intent));
ALTER TABLE site_node_dns ADD COLUMN authority_fingerprint TEXT;

ALTER TABLE site_node_dns ADD COLUMN last_attempt_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE site_node_dns ADD COLUMN cleanup_id TEXT;

ALTER TABLE site_node_dns ADD COLUMN operation_kind TEXT NOT NULL DEFAULT 'create' CHECK(operation_kind IN ('create','update'));
ALTER TABLE site_node_dns ADD COLUMN operation_id TEXT;
ALTER TABLE site_node_dns ADD COLUMN desired_ipv4 TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(desired_ipv4));
ALTER TABLE site_node_dns ADD COLUMN desired_ipv6 TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(desired_ipv6));
