-- Native source writes; URL jobs share the same atomic snapshot commit.
ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source'));
CREATE FUNCTION source_write_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;
 v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';
 v_source JSONB:=p_input->'source';v_snapshot JSONB:=p_input->'snapshot';v_plan JSONB:=p_input->'plan';
 r JSONB:=p_input->'receipt';cfg usage_policy%ROWTYPE;v_group JSONB;v_old sources%ROWTYPE;
 v_policy JSONB:=COALESCE(p_input->'distribution','{"enabled":false,"max_unique_ips":5,"window_seconds":21600}'::JSONB);
BEGIN
 IF p_action NOT IN('source_create','source_replace') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p->>'kind'='source_refresh' AND (p_action<>'source_replace' OR p_input->'edit' IS NOT NULL OR p_input->'job' IS NULL OR p_input->'job'->>'refresh_generation' IS DISTINCT FROM p->'authority'->>'generation' OR p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO actor FROM source_actor_v1(p,v_now,'sources:write',CASE WHEN p_action='source_replace' THEN v_id END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';
 ELSIF p->>'kind'='source_refresh' THEN SELECT ak.* INTO k FROM source_refresh_schedules rs JOIN api_keys ak ON ak.id=rs.delegate_key_id WHERE rs.source_id=p->'authority'->>'source_id';END IF;
 IF k.id IS NOT NULL THEN
  IF p_action='source_create' AND (NOT COALESCE((k.resource_policy::JSONB->'sources'->>'allow_create')::BOOLEAN,FALSE) OR COALESCE(jsonb_array_length(k.resource_policy::JSONB->'sources'->'existing_ids'),0)>=100) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF (p_input ? 'distribution' OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_plan->'mappings') m WHERE m->>'group_id'<>v_plan->>'target')) AND NOT k.scopes::JSONB ? 'sources:policy' THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id IN(SELECT g->>'id' FROM jsonb_array_elements(v_plan->'groups') g) AND NOT k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 END IF;
 SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 IF p_action='source_create' THEN
  IF v_source->>'kind' NOT IN('manual','subscription_url') OR v_source->>'owner_id' IS DISTINCT FROM actor.id OR v_source->>'id' IS DISTINCT FROM v_id OR v_source->>'snapshot_id' IS DISTINCT FROM v_snapshot->>'id' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM sources WHERE owner_id=actor.id AND kind<>'managed' AND deleted_at IS NULL)>=cfg.sources_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF p->>'kind'='key' AND v_source->'sharing'->>'visibility'<>'private' AND NOT k.scopes::JSONB ? 'sources:share' THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF v_source->>'kind'='subscription_url' AND (p_input->>'sealed_url' IS NULL OR p_input->'job'->>'source_id' IS DISTINCT FROM v_id OR p_input->'job'->>'authorization_sealed' IS NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,status,snapshot_id,created_at)
   VALUES(v_id,actor.id,v_source->>'name',v_source->>'kind',v_source->'sharing'->>'visibility',v_source->'sharing',v_source->'record','active',v_snapshot->>'id',v_source->>'created_at');
  INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES(v_id,actor.id,(v_policy->>'enabled')::BOOLEAN::INTEGER,(v_policy->>'max_unique_ips')::INTEGER,(v_policy->>'window_seconds')::INTEGER);
  INSERT INTO source_limit_bindings VALUES(v_id,v_id);
  FOR v_group IN SELECT value FROM jsonb_array_elements(v_source->'sharing'->'groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=v_group->>'id' AND status='active' AND revision=(v_group->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(v_group->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=v_group->>'id' AND gm.member_id=mid)) THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO source_group_grants SELECT v_id,v_group->>'id',value FROM jsonb_array_elements_text(v_group->'member_ids');
  END LOOP;
 ELSE
  SELECT * INTO v_old FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF v_old.kind='managed' OR (v_old.kind='subscription_url' AND (p_input->'remote' IS NULL OR p_input->'job' IS NULL)) THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
  IF v_old.kind='subscription_url' AND v_old.refresh_paused THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF v_old.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR v_old.status<>'active' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'edit' IS NOT NULL THEN
   IF v_old.kind<>'manual' OR p_input->'edit'->>'action' NOT IN('source.node_added','source.node_updated','source.node_deleted') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   IF p_input->'edit'->>'action' IN('source.node_updated','source.node_deleted') AND (p_input->'edit'->'impact' IS NULL OR source_impact_v1(v_id,p_input->'edit'->'impact'->>'nodeId') IS DISTINCT FROM p_input->'edit'->'impact'->'snapshot') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_input->'edit'->>'action'='source.node_added' AND (r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
  IF p_input->'job' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=p_input->'job'->>'id' AND j.source_id=v_id AND j.expected_revision=v_old.revision AND j.state='running' AND j.lease_token=p_input->'job'->>'lease_token' AND j.lease_until>v_now AND j.refresh_generation IS NOT DISTINCT FROM (p_input->'job'->>'refresh_generation')::INTEGER AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=v_id AND rs.generation=j.refresh_generation AND source_refresh_valid_v1(rs,v_now))) FOR UPDATE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE source_sync_jobs SET previous_snapshot_id=v_old.snapshot_id WHERE id=p_input->'job'->>'id';
  END IF;
  UPDATE sources SET snapshot_id=v_snapshot->>'id',revision=revision+1 WHERE id=v_id;
 END IF;
 INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(v_snapshot->>'id',v_id,v_snapshot->>'sealed_nodes',(v_snapshot->>'safe_nodes')::JSONB,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
 PERFORM source_identity_commit_v1(actor.id,v_id,v_snapshot->>'id',v_plan);
 IF p_action='source_create' THEN
  IF v_source->>'kind'='subscription_url' THEN
   INSERT INTO source_remote(source_id,sealed_url,input_format,sealed_headers,header_names) VALUES(v_id,p_input->>'sealed_url',v_source->'remote'->>'input_format',p_input->>'sealed_headers',v_source->'remote'->'header_names');
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,created_at) VALUES(p_input->'job'->>'id',v_id,1,'queued',p_input->'job'->>'authorization_sealed',v_now);
  END IF;
  IF p->>'kind'='key' THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{sources,existing_ids}',COALESCE(resource_policy::JSONB->'sources'->'existing_ids','[]'::JSONB)||jsonb_build_array(v_id))::TEXT WHERE id=k.id;END IF;
  IF v_source->'remote'->'refresh'->>'interval_seconds' IS NOT NULL THEN PERFORM source_refresh_configure_v1(p,v_id,(v_source->'remote'->'refresh'->>'interval_seconds')::INTEGER,v_now);END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'edit'->>'action'='source.node_added' THEN
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'remote' IS NOT NULL THEN
  UPDATE source_remote SET sealed_url=COALESCE(p_input->'remote'->>'sealedUrl',sealed_url),sealed_headers=COALESCE(p_input->'remote'->>'sealedHeaders',sealed_headers),header_names=COALESCE(p_input->'remote'->'headerNames',header_names),format=p_input->'remote'->>'format',last_success_at=v_now,checked_at=v_now,last_error=NULL WHERE source_id=v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
  PERFORM source_refresh_finish_v1(p_input->'job',TRUE,NULL,v_now);
  UPDATE source_sync_jobs SET result_snapshot_id=v_snapshot->>'id',state='succeeded',finished_at=v_now,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=p_input->'job'->>'id';
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->'job'->>'id',actor.id,'source.sync_succeeded',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id') ON CONFLICT(id) DO NOTHING;
 END IF;
 IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id,resource_revision) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_create' THEN 'source.created' ELSE COALESCE(p_input->'edit'->>'action','source.nodes_replaced') END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id',CASE WHEN p_action='source_replace' THEN (p_input->>'revision')::INTEGER+1 END);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;
REVOKE ALL ON FUNCTION source_write_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_write_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_write_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
