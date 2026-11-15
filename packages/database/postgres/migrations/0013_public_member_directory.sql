CREATE FUNCTION member_directory_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;
BEGIN
 IF p_action<>'public_members' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'members:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN
  SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';
  IF p_input->>'group_id' IS NOT NULL AND NOT k.resource_policy::JSONB->'groups'->'existing_ids' ? (p_input->>'group_id') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 END IF;
 WITH page AS MATERIALIZED(
  SELECT m.id,m.display_name,m.bio,m.role,m.avatar_hash FROM members m WHERE m.status='active' AND m.id>COALESCE(p_input->>'cursor','')
   AND (p_input->>'id' IS NULL OR m.id=p_input->>'id')
   AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id' AND (actor.role<>'member' OR g.status='active')))
   ORDER BY m.id LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(m)||jsonb_build_object(
   'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id),'[]'::JSONB) FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id AND g.status='active' WHERE gm.member_id=m.id AND (p->>'kind'='session' OR (k.scopes::JSONB ? 'groups:read' AND k.resource_policy::JSONB->'groups'->'existing_ids' ? g.id))),
   'visible_share_count',CASE WHEN p->>'kind'='key' AND NOT k.scopes::JSONB ? 'sources:read' THEN NULL ELSE
    (SELECT count(*) FROM sources s WHERE s.owner_id=m.id AND s.visibility<>'private' AND s.status='active' AND (s.kind='managed' OR EXISTS(SELECT 1 FROM source_snapshots n WHERE n.id=s.snapshot_id AND n.source_id=s.id)) AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' THEN k.id END)) END
 ) ORDER BY m.id),'[]'::JSONB) INTO result FROM page m;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION member_directory_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION member_directory_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION member_directory_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $grant$;
