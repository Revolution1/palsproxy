-- Current source model. No legacy copies or runtime backfill.
CREATE TABLE sources (
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES members(id),name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('manual','subscription_url','managed')),
 visibility TEXT NOT NULL CHECK(visibility IN('private','circle','groups')),
 sharing JSONB NOT NULL,record JSONB NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),snapshot_id TEXT NOT NULL,created_at TEXT NOT NULL,
 refresh_paused BOOLEAN NOT NULL DEFAULT FALSE,distribution_paused BOOLEAN NOT NULL DEFAULT FALSE,deleted_at TEXT
) USING heap;
CREATE INDEX sources_owner ON sources(owner_id,id);
CREATE TABLE source_snapshots(id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES sources(id),sealed_nodes TEXT NOT NULL,safe_nodes JSONB NOT NULL,created_at TEXT NOT NULL) USING heap;
CREATE INDEX source_snapshots_source ON source_snapshots(source_id,id);
CREATE TABLE source_group_grants(source_id TEXT NOT NULL REFERENCES sources(id),group_id TEXT NOT NULL REFERENCES member_groups(id),member_id TEXT NOT NULL REFERENCES members(id),PRIMARY KEY(source_id,group_id,member_id)) USING heap;
CREATE INDEX source_grants_member ON source_group_grants(member_id,source_id);
CREATE FUNCTION source_visible_v1(s sources,p_member TEXT,p_key TEXT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $visible$
 SELECT s.deleted_at IS NULL AND EXISTS(SELECT 1 FROM members m WHERE m.id=s.owner_id AND m.status='active')
 AND (s.owner_id=p_member OR (s.status='active' AND NOT COALESCE(s.sharing->'excluded_member_ids','[]'::JSONB) ? p_member
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM source_group_grants sg JOIN member_group_members gm ON gm.group_id=sg.group_id AND gm.member_id=sg.member_id JOIN member_groups g ON g.id=sg.group_id AND g.status='active' WHERE sg.source_id=s.id AND sg.member_id=p_member)))))
 AND (p_key IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p_key AND k.member_id=p_member AND k.scopes::JSONB ? 'sources:read' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id));
$visible$;
-- Callers must first authenticate with business_actor_v1 in the same transaction.
REVOKE ALL ON FUNCTION source_visible_v1(sources,TEXT,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_visible_v1(sources,TEXT,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON sources,source_snapshots,source_group_grants TO service_role;
  GRANT EXECUTE ON FUNCTION source_visible_v1(sources,TEXT,TEXT) TO service_role;
 END IF;
END $grant$;
