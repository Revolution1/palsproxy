CREATE FUNCTION source_edit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;current_source sources%ROWTYPE;
 v_id TEXT:=p_input->>'id';edit JSONB:=p_input->'edit';sharing_changed BOOLEAN;g JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_update','source_record','source_metadata') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:write','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO current_source FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF current_source.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF current_source.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='source_metadata' THEN
  IF current_source.status<>'active' OR NOT EXISTS(SELECT 1 FROM source_snapshots snap,jsonb_array_elements(snap.safe_nodes) node WHERE snap.id=current_source.snapshot_id AND snap.source_id=v_id AND node->>'id'=p_input->>'node_id') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'source' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_id OR p_input->'receipt'->>'response_json' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE sources SET revision=revision+1 WHERE id=v_id;
  INSERT INTO source_node_metadata(source_id,node_id,region,tags) VALUES(v_id,p_input->>'node_id',p_input->'metadata'->>'region',p_input->'metadata'->'tags') ON CONFLICT(source_id,node_id) DO UPDATE SET region=excluded.region,tags=excluded.tags;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','source',v_id,p_input->'receipt'->>'response_json',NULL,(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 ELSIF p_action='source_record' THEN
  UPDATE sources SET record=p_input->'record',revision=revision+1 WHERE id=v_id;
 ELSE
  sharing_changed:=current_source.sharing IS DISTINCT FROM edit->'sharing';
  IF sharing_changed AND p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys WHERE id=p->>'key_id' AND scopes::JSONB ? 'sources:share') THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF sharing_changed THEN
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=g->>'id' AND status='active' AND revision=(g->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(g->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g->>'id' AND gm.member_id=mid)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=COALESCE(edit->'record',record),revision=revision+1 WHERE id=v_id;
  IF sharing_changed THEN
   DELETE FROM source_group_grants WHERE source_id=v_id;
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    INSERT INTO source_group_grants SELECT v_id,g->>'id',value FROM jsonb_array_elements_text(g->'member_ids');
   END LOOP;
  END IF;
 END IF;
 IF p_action='source_update' AND current_source.status IS DISTINCT FROM edit->>'status' THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_metadata' THEN 'source.node_metadata_updated' WHEN p_action='source_record' THEN 'source.record_updated' ELSE 'source.updated' END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION source_edit_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_edit_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_edit_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
