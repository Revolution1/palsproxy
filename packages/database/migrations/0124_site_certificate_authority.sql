-- Exact-node authority metadata, not a copy of the operator credential.
ALTER TABLE dns_connections ADD COLUMN site_node_id TEXT REFERENCES node_instances(id);
CREATE UNIQUE INDEX dns_connections_site_node ON dns_connections(site_node_id) WHERE site_node_id IS NOT NULL;

ALTER TABLE site_node_dns ADD COLUMN creator_kind TEXT NOT NULL DEFAULT 'session' CHECK(creator_kind IN ('session','key'));
ALTER TABLE site_node_dns ADD COLUMN creator_key_hash TEXT;
