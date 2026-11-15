CREATE FUNCTION source_sharing_state_v1(p_source TEXT,p_sharing JSONB) RETURNS JSONB
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object(
 'members',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id) FROM members),'[]'::JSONB),
 'groups',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'revision',g.revision,'status',g.status,'members',COALESCE((SELECT jsonb_agg(member_id ORDER BY member_id) FROM member_group_members WHERE group_id=g.id),'[]'::JSONB)) ORDER BY g.id) FROM member_groups g WHERE g.id IN(SELECT value->>'id' FROM jsonb_array_elements(p_sharing->'groups') UNION SELECT value->>'id' FROM sources s,jsonb_array_elements(s.sharing->'groups') WHERE s.id=p_source)),'[]'::JSONB),
 'grants',COALESCE((SELECT jsonb_agg(jsonb_build_object('group_id',group_id,'member_id',member_id) ORDER BY group_id,member_id) FROM source_group_grants WHERE source_id=p_source),'[]'::JSONB));
$fn$;
CREATE FUNCTION source_sharing_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; actor members%ROWTYPE; src sources%ROWTYPE; v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_id TEXT:=p_input->>'id'; proposal JSONB:=p_input->'proposal'; snapshot JSONB:=p_input->'snapshot'; audience JSONB; item JSONB; g source_limit_groups%ROWTYPE;
BEGIN
 IF p_action NOT IN('sharing_inspect','sharing_save','sharing_policy_assert') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:share','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO src FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF src.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p_action='sharing_inspect' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('id',src.id,'revision',src.revision,'kind',src.kind,'status',src.status,'distribution_paused',CASE WHEN src.distribution_paused THEN 1 ELSE 0 END,'sharing',src.sharing::TEXT,'audience_state',source_sharing_state_v1(v_id,proposal->'sharing')::TEXT));
 END IF;
 IF p_action='sharing_save' THEN
  audience:=source_sharing_state_v1(v_id,proposal->'sharing');
  IF src.revision IS DISTINCT FROM (snapshot->>'revision')::INTEGER OR audience IS DISTINCT FROM (snapshot->>'audience_state')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:policy','sources',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id WHERE b.source_id=v_id AND lg.id=p_input->'group'->>'id' AND lg.owner_id=actor.id FOR UPDATE OF lg;
  IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p->>'kind'='key' AND EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id=g.id AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='sharing_policy_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF NOT EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=(p_input->>'account_revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_input->'account_groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM source_limit_groups WHERE id=item->>'id' AND owner_id=item->>'owner_id' AND revision=(item->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  UPDATE source_limit_groups SET enabled=CASE WHEN (proposal->'distribution'->'policy'->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(proposal->'distribution'->'policy'->>'max_unique_ips')::INTEGER,window_seconds=(proposal->'distribution'->'policy'->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 END IF;
 UPDATE sources SET visibility=proposal->'sharing'->>'visibility',sharing=proposal->'sharing',revision=revision+1 WHERE id=v_id;
 DELETE FROM source_group_grants WHERE source_id=v_id;
 FOR item IN SELECT value FROM jsonb_array_elements(proposal->'sharing'->'groups') LOOP
  INSERT INTO source_group_grants SELECT v_id,item->>'id',value FROM jsonb_array_elements_text(item->'member_ids');
 END LOOP;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sharing_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
DO $roles$ DECLARE signature TEXT;r TEXT; BEGIN
 FOREACH signature IN ARRAY ARRAY['source_sharing_state_v1(TEXT,JSONB)','source_sharing_v1(TEXT,JSONB,TEXT)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION '||signature||' FROM PUBLIC';
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',signature,r);END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION '||signature||' TO service_role';END IF;
 END LOOP;
END $roles$;
