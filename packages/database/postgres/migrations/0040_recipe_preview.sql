CREATE FUNCTION recipe_preview_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;item JSONB;assets JSONB:='[]';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF jsonb_array_length(p_input->'managed')>0 THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p_input->>'id' IS NOT NULL THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->>'id','version',p_input->'version'));END IF;
 IF p_input->'script' IS NOT NULL AND p_input->'script'<>'null'::JSONB THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->'script'->>'recipe_id','version',p_input->'script'->'version'));END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(assets) LOOP
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'recipes:read','recipes',item->>'id')) OR NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=item->>'id' AND r.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF r,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION recipe_preview_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION recipe_preview_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION recipe_preview_v1(JSONB) TO service_role;END IF;
END $roles$;
