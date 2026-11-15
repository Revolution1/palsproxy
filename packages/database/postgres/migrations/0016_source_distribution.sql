-- Current model only: identities are keyed digests, never upstream URLs or passwords.
CREATE TABLE source_limit_groups (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
 max_unique_ips INTEGER NOT NULL DEFAULT 5 CHECK(max_unique_ips BETWEEN 1 AND 1000),
 window_seconds INTEGER NOT NULL DEFAULT 21600 CHECK(window_seconds BETWEEN 300 AND 604800),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE TABLE source_limit_bindings(source_id TEXT PRIMARY KEY REFERENCES sources(id),group_id TEXT NOT NULL REFERENCES source_limit_groups(id));
CREATE INDEX source_limit_bindings_group ON source_limit_bindings(group_id);
CREATE TABLE source_ip_issues(group_id TEXT NOT NULL REFERENCES source_limit_groups(id),ip_key TEXT NOT NULL,last_issued_at BIGINT NOT NULL,PRIMARY KEY(group_id,ip_key));
CREATE INDEX source_ip_issues_window ON source_ip_issues(group_id,last_issued_at);
CREATE TABLE source_limit_identities(owner_id TEXT NOT NULL REFERENCES members(id),identity_key TEXT NOT NULL,group_id TEXT NOT NULL REFERENCES source_limit_groups(id),PRIMARY KEY(owner_id,identity_key));
CREATE INDEX source_limit_identities_group ON source_limit_identities(group_id);
CREATE INDEX source_limit_identities_key ON source_limit_identities(identity_key,group_id);
CREATE TABLE source_limit_index(source_id TEXT PRIMARY KEY REFERENCES sources(id),snapshot_id TEXT NOT NULL REFERENCES source_snapshots(id),identity_version INTEGER NOT NULL DEFAULT 2 CHECK(identity_version=2));
CREATE TABLE source_distribution_state(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0));
INSERT INTO source_distribution_state(id) VALUES(1);
-- This snapshot is private input to a later authorized write, not a public API result.
CREATE FUNCTION source_identity_plan_v1(p_owner TEXT,p_source TEXT,p_keys JSONB) RETURNS JSONB
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 WITH mappings AS MATERIALIZED (
  SELECT identity_key,group_id FROM source_limit_identities
  WHERE owner_id=p_owner AND p_keys ? identity_key ORDER BY identity_key
 ), groups AS MATERIALIZED (
  SELECT g.id,g.revision FROM source_limit_groups g WHERE g.owner_id=p_owner
  AND (g.id IN(SELECT group_id FROM source_limit_bindings WHERE source_id=p_source)
   OR g.id IN(SELECT group_id FROM mappings)) ORDER BY g.id
 )
 SELECT jsonb_build_object(
  'target',COALESCE((SELECT b.group_id FROM source_limit_bindings b JOIN sources s ON s.id=b.source_id AND s.owner_id=p_owner WHERE b.source_id=p_source),p_source),
  'keys',p_keys,
  'mappings',COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.identity_key) FROM mappings m),'[]'::JSONB),
  'groups',COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.id) FROM groups g),'[]'::JSONB)
 );
$fn$;
REVOKE ALL ON FUNCTION source_identity_plan_v1(TEXT,TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_identity_plan_v1(TEXT,TEXT,JSONB) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON source_limit_groups,source_limit_bindings,source_ip_issues,source_limit_identities,source_limit_index,source_distribution_state TO service_role;
  GRANT EXECUTE ON FUNCTION source_identity_plan_v1(TEXT,TEXT,JSONB) TO service_role;
 END IF;
END $roles$;
