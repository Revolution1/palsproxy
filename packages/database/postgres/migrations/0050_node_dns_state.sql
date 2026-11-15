-- Current DNS operation state used by node publication and Cloudflare adapters.
CREATE TABLE node_dns_expectations (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 revision BIGINT NOT NULL CHECK(revision>1),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 ipv4 TEXT NOT NULL CHECK((ipv4::jsonb IS NOT NULL)),
 ipv6 TEXT NOT NULL CHECK((ipv6::jsonb IS NOT NULL))
);
CREATE TABLE site_node_dns (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 binding_id TEXT NOT NULL UNIQUE,
 instance_id TEXT NOT NULL,
 zone_id TEXT NOT NULL,
 zone_name TEXT NOT NULL,
 name TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL DEFAULT 'waiting_address' CHECK(state IN ('waiting_address','pending','submitting','unconfirmed','configured','conflict','failed','cleaning','cleaned')),
 revision BIGINT NOT NULL DEFAULT 1 CHECK(revision>0),
 records TEXT NOT NULL DEFAULT '[]' CHECK((records::jsonb IS NOT NULL)),
 created_at TEXT NOT NULL
, intent TEXT NOT NULL DEFAULT 'null' CHECK((intent::jsonb IS NOT NULL)), authority_fingerprint TEXT, last_attempt_at BIGINT NOT NULL DEFAULT 0, cleanup_id TEXT, operation_kind TEXT NOT NULL DEFAULT 'create' CHECK(operation_kind IN ('create','update')), operation_id TEXT, desired_ipv4 TEXT NOT NULL DEFAULT '[]' CHECK((desired_ipv4::jsonb IS NOT NULL)), desired_ipv6 TEXT NOT NULL DEFAULT '[]' CHECK((desired_ipv6::jsonb IS NOT NULL)), creator_kind TEXT NOT NULL DEFAULT 'session' CHECK(creator_kind IN ('session','key')), creator_key_hash TEXT);
CREATE TABLE dns_operations (
 id TEXT PRIMARY KEY,
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision BIGINT NOT NULL CHECK(connection_revision>0),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 preview_id TEXT NOT NULL UNIQUE,
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 preview TEXT NOT NULL CHECK((preview::jsonb IS NOT NULL)),
 intent TEXT NOT NULL CHECK((intent::jsonb IS NOT NULL)),
 authority_fingerprint TEXT NOT NULL,
 records_fingerprint TEXT NOT NULL,
 expires_at BIGINT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('prepared','submitting','unconfirmed','conflict','confirmed','cancelled')),
 revision BIGINT NOT NULL CHECK(revision>0),
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL
, kind TEXT NOT NULL DEFAULT 'create' CHECK(kind IN ('create','update','delete')), mutation TEXT CHECK(mutation IS NULL OR (mutation::jsonb IS NOT NULL)));
CREATE TABLE node_dns_previews (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 id TEXT NOT NULL UNIQUE,
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 connection_revision BIGINT NOT NULL CHECK(connection_revision>0),
 started_at TEXT NOT NULL,
 expires_at BIGINT NOT NULL,
 preview TEXT NOT NULL CHECK((preview::jsonb IS NOT NULL)),
 intent TEXT NOT NULL CHECK((intent::jsonb IS NOT NULL)),
 authority_fingerprint TEXT,
 records_fingerprint TEXT
);
CREATE TABLE node_dns_mutation_previews (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 id TEXT NOT NULL UNIQUE,
 binding_operation_id TEXT NOT NULL REFERENCES dns_operations(id),
 binding_revision BIGINT NOT NULL CHECK(binding_revision>0),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision BIGINT NOT NULL CHECK(connection_revision>0),
 started_at TEXT NOT NULL,
 expires_at BIGINT NOT NULL,
 preview TEXT NOT NULL CHECK((preview::jsonb IS NOT NULL)),
 intent TEXT NOT NULL CHECK((intent::jsonb IS NOT NULL)),
 authority_fingerprint TEXT,
 records_fingerprint TEXT
);
CREATE TABLE node_dns_observations (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_revision BIGINT NOT NULL CHECK(node_revision>0),
 started_at TEXT NOT NULL,
 observation TEXT NOT NULL CHECK((observation::jsonb IS NOT NULL))
);
CREATE TABLE node_domain_bindings (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 operation_id TEXT NOT NULL UNIQUE REFERENCES dns_operations(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 records TEXT NOT NULL CHECK((records::jsonb IS NOT NULL) AND jsonb_typeof(records::jsonb)='array'),
 revision BIGINT NOT NULL CHECK(revision>0),
 created_at BIGINT NOT NULL,
 UNIQUE(zone_id,name)
);
CREATE TABLE "node_domain_binding_history" (
 operation_id TEXT PRIMARY KEY REFERENCES dns_operations(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 records TEXT NOT NULL CHECK((records::jsonb IS NOT NULL) AND jsonb_typeof(records::jsonb)='array'),
 revision BIGINT NOT NULL CHECK(revision>0),
 created_at BIGINT NOT NULL,
 detached_at BIGINT NOT NULL,
 reason TEXT NOT NULL CHECK(reason IN ('node_archived','manual','updated','deleted'))
);
CREATE UNIQUE INDEX dns_operations_domain_lock ON dns_operations(zone_id,name) WHERE state NOT IN ('confirmed','cancelled');
CREATE UNIQUE INDEX dns_operations_node_lock ON dns_operations(node_id) WHERE state NOT IN ('confirmed','cancelled');
CREATE INDEX node_domain_binding_history_node ON node_domain_binding_history(node_id,detached_at DESC,operation_id DESC);
REVOKE ALL ON node_dns_expectations,site_node_dns,dns_operations,node_dns_previews,node_dns_mutation_previews,node_dns_observations,node_domain_bindings,node_domain_binding_history FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON node_dns_expectations,site_node_dns,dns_operations,node_dns_previews,node_dns_mutation_previews,node_dns_observations,node_domain_bindings,node_domain_binding_history FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON node_dns_expectations,site_node_dns,dns_operations,node_dns_previews,node_dns_mutation_previews,node_dns_observations,node_domain_bindings,node_domain_binding_history TO service_role;END IF;
END $roles$;
