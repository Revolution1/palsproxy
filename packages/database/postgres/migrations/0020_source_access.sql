CREATE FUNCTION source_access_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';n INTEGER;
BEGIN
 IF p->>'kind'='source_refresh' AND p_action<>'source_plan' THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO actor FROM source_actor_v1(p,v_now,CASE WHEN p_action='source_assert_node' AND NOT COALESCE((p_input->>'writing')::BOOLEAN,FALSE) THEN 'sources:read' ELSE 'sources:write' END,CASE WHEN p_action='source_assert_node' OR p->>'kind'='source_refresh' THEN v_id END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';ELSIF p->>'kind'='source_refresh' THEN SELECT ak.* INTO k FROM source_refresh_schedules rs JOIN api_keys ak ON ak.id=rs.delegate_key_id WHERE rs.source_id=p->'authority'->>'source_id';END IF;
 CASE p_action
 WHEN 'source_owner_name' THEN
  IF v_id<>actor.id THEN RETURN jsonb_build_object('error','forbidden');END IF;
  result:=to_jsonb(actor.display_name);
 WHEN 'source_plan' THEN
  result:=source_identity_plan_v1(actor.id,v_id,p_input->'keys');
  IF k.id IS NOT NULL AND (EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id IN(SELECT g->>'id' FROM jsonb_array_elements(result->'groups') g) AND NOT k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id) OR (EXISTS(SELECT 1 FROM jsonb_array_elements(result->'mappings') m WHERE m->>'group_id'<>result->>'target') AND NOT k.scopes::JSONB ? 'sources:policy')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 WHEN 'source_receipt' THEN
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN s.status='active' AND s.deleted_at IS NULL AND (p->>'kind'='session' OR k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN sources s ON s.id=r.resource_id AND s.owner_id=actor.id WHERE r.id=p_input->>'receipt_id' AND r.resource_kind='source';
 WHEN 'source_clean_receipts' THEN
  n:=(p_input->>'limit')::INTEGER;
  IF n IS NULL OR n NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='source' AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at LIMIT n);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='source' AND created_at<v_now-604800 ORDER BY created_at LIMIT n);
 WHEN 'source_assert_node' THEN
  IF NOT EXISTS(SELECT 1 FROM sources WHERE id=v_id AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER AND snapshot_id=p_input->>'snapshot_id' AND kind='manual' AND deleted_at IS NULL) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION source_access_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_access_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_access_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
