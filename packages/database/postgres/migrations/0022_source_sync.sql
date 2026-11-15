-- URL-source work uses the same leased jobs as D1. Only deployment credentials call this RPC.
CREATE TABLE source_remote (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),sealed_url TEXT NOT NULL,
 input_format TEXT NOT NULL CHECK(input_format IN('auto','clash','uri','base64-uri')),
 sealed_headers TEXT,header_names JSONB NOT NULL DEFAULT '[]',
 last_success_at BIGINT,checked_at BIGINT,last_error TEXT,format TEXT
);
CREATE TABLE source_sync_jobs (
 id TEXT PRIMARY KEY,source_id TEXT NOT NULL REFERENCES sources(id),expected_revision INTEGER NOT NULL,
 refresh_generation INTEGER,authorization_sealed TEXT,replacement_sealed TEXT,replacement_headers_sealed TEXT,
 state TEXT NOT NULL CHECK(state IN('queued','running','succeeded','failed','cancelled')),
 created_at BIGINT NOT NULL,started_at BIGINT,finished_at BIGINT,error_code TEXT,
 lease_token TEXT,lease_until BIGINT,attempts INTEGER NOT NULL DEFAULT 0,
 previous_snapshot_id TEXT,result_snapshot_id TEXT,ordinal BIGINT GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX source_sync_pending ON source_sync_jobs(state,created_at,id);
CREATE INDEX source_sync_latest ON source_sync_jobs(source_id,created_at DESC,ordinal DESC);
CREATE TABLE source_fetch_attempts(source_id TEXT PRIMARY KEY REFERENCES sources(id),attempted_at BIGINT NOT NULL);

CREATE FUNCTION source_sync_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));p JSONB:=p_input->'principal';
 actor members%ROWTYPE;k api_keys%ROWTYPE;v_plan JSONB:=p_input->'headers'->'identities';cfg usage_policy%ROWTYPE;j source_sync_jobs%ROWTYPE;v_job JSONB:=p_input->'job';s sources%ROWTYPE;
 result JSONB;v_id TEXT:=p_input->>'id';v_limit INTEGER:=COALESCE((p_input->>'limit')::INTEGER,10);
BEGIN
 IF p_action NOT IN('source_history','source_import_settings','source_remote','source_enqueue','source_sync_claim','source_sync_authorize','source_sync_validate','source_sync_fail','source_sync_pending') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p_action IN('source_history','source_import_settings','source_remote','source_enqueue','source_sync_authorize') THEN
  IF p->>'kind'='source_refresh' AND p_action<>'source_remote' THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT * INTO actor FROM source_actor_v1(p,v_now,CASE WHEN p_action='source_history' THEN 'sources:read' ELSE 'sources:write' END,COALESCE(v_id,v_job->>'source_id'));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 END IF;
 IF p_action='source_history' THEN
  SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF s.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
  WITH history AS (
   SELECT 'event:'||e.id AS id,'operation' AS kind,e.action,e.created_at_order AS created_at,NULL::TEXT AS state,NULL::TEXT AS error_code FROM audit_events e WHERE e.resource_id=v_id AND e.action LIKE 'source.%' AND NOT EXISTS(SELECT 1 FROM source_sync_jobs sj WHERE sj.id=e.id)
   UNION ALL SELECT 'sync:'||sj.id,'sync','source.sync_'||sj.state,to_char(to_timestamp(sj.finished_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),sj.state,sj.error_code FROM source_sync_jobs sj WHERE sj.source_id=v_id AND sj.state IN('succeeded','failed','cancelled')
  ),page AS(SELECT * FROM history h WHERE COALESCE(p_input->>'time','')='' OR (h.created_at,h.id)<(p_input->>'time',p_input->>'key') ORDER BY h.created_at DESC,h.id DESC LIMIT 51)
  SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page.created_at DESC,page.id DESC),'[]'::JSONB) INTO result FROM page;
 ELSIF p_action='source_remote' THEN
  SELECT jsonb_build_object('sealed_url',r.sealed_url,'input_format',r.input_format,'sealed_headers',r.sealed_headers) INTO result
   FROM source_remote r JOIN sources x ON x.id=r.source_id WHERE x.id=v_id AND x.owner_id=actor.id AND x.deleted_at IS NULL;
 ELSIF p_action='source_enqueue' THEN
  SELECT * INTO s FROM sources WHERE id=v_job->>'source_id' AND owner_id=actor.id AND revision=(v_job->>'expected_revision')::INTEGER AND kind='subscription_url' AND status='active' AND deleted_at IS NULL AND NOT refresh_paused FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF v_job->>'refresh_generation' IS NOT NULL OR v_job->>'authorization_sealed' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,replacement_sealed,replacement_headers_sealed,created_at)
   VALUES(v_job->>'id',s.id,s.revision,'queued',v_job->>'authorization_sealed',v_job->>'replacement_sealed',v_job->>'replacement_headers_sealed',v_now);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sync_queued',s.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 ELSIF p_action='source_import_settings' THEN
  SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER AND kind='subscription_url' AND status='active' AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'headers' IS NOT NULL THEN
   IF p_input->'headers'->>'snapshotId' IS DISTINCT FROM s.snapshot_id THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p->>'kind'='key' THEN
    SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';
    IF EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id IN(SELECT g->>'id' FROM jsonb_array_elements(v_plan->'groups') g) AND NOT k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id) OR (EXISTS(SELECT 1 FROM jsonb_array_elements(v_plan->'mappings') m WHERE m->>'group_id'<>v_plan->>'target') AND NOT k.scopes::JSONB ? 'sources:policy') THEN RETURN jsonb_build_object('error','forbidden');END IF;
   END IF;
  END IF;
  SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
  UPDATE sources SET revision=revision+1 WHERE id=v_id;
  UPDATE source_remote SET input_format=p_input->>'input_format',sealed_headers=COALESCE(p_input->'headers'->>'sealed',sealed_headers),header_names=COALESCE(p_input->'headers'->'names',header_names) WHERE source_id=v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF p_input->'headers' IS NOT NULL THEN PERFORM source_identity_commit_v1(actor.id,v_id,s.snapshot_id,v_plan);END IF;
  IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
  PERFORM source_refresh_reconcile_v1(v_id,v_now);
  IF p_input ? 'refresh_interval' THEN PERFORM source_refresh_configure_v1(p,v_id,(p_input->>'refresh_interval')::INTEGER,v_now);END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) SELECT id,actor.id,'source.sync_cancelled',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM source_sync_jobs WHERE source_id=v_id AND state IN('queued','running') ON CONFLICT(id) DO NOTHING;
  UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_import_settings_changed',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_id AND state IN('queued','running');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.import_settings_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 ELSIF p_action='source_sync_pending' THEN
  IF v_limit<1 OR v_limit>256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',q.id)),'[]') INTO result FROM (SELECT id FROM source_sync_jobs WHERE state='queued' OR (state='running' AND lease_until<=v_now) ORDER BY created_at,id LIMIT v_limit) q;
 ELSIF p_action='source_sync_claim' THEN
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('data',NULL);END IF;
  -- Serialize per source, including two different queued jobs competing for its fetch interval.
  PERFORM pg_advisory_xact_lock(hashtextextended('source-fetch:'||j.source_id,0));
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_id FOR UPDATE;
  IF NOT (j.state='queued' OR (j.state='running' AND j.lease_until<=v_now)) OR EXISTS(SELECT 1 FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=j.source_id AND a.attempted_at+u.refresh_minutes*60>v_now) THEN RETURN jsonb_build_object('data',NULL);END IF;
  UPDATE source_sync_jobs SET state='running',started_at=COALESCE(started_at,v_now),lease_token=gen_random_uuid()::TEXT,lease_until=v_now+60,attempts=attempts+1 WHERE id=v_id RETURNING * INTO j;
  INSERT INTO source_fetch_attempts VALUES(j.source_id,v_now) ON CONFLICT(source_id) DO UPDATE SET attempted_at=excluded.attempted_at;
  result:=to_jsonb(j)-'ordinal'-'previous_snapshot_id'-'result_snapshot_id';
 ELSE
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_job->>'id' AND state='running' AND lease_token=v_job->>'lease_token' AND lease_until>v_now AND source_id=v_job->>'source_id' AND expected_revision=(v_job->>'expected_revision')::INTEGER AND refresh_generation IS NOT DISTINCT FROM (v_job->>'refresh_generation')::INTEGER FOR UPDATE;
  IF NOT FOUND THEN
   IF p_action='source_sync_fail' THEN RETURN jsonb_build_object('data',NULL);END IF;
   RETURN jsonb_build_object('error','revision_conflict');
  END IF;
  IF p_action<>'source_sync_fail' AND j.refresh_generation IS NOT NULL AND NOT EXISTS(SELECT 1 FROM source_refresh_schedules rs JOIN sources src ON src.id=rs.source_id WHERE rs.source_id=j.source_id AND rs.generation=j.refresh_generation AND src.revision=j.expected_revision AND source_refresh_valid_v1(rs,v_now)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='source_sync_authorize' AND NOT EXISTS(SELECT 1 FROM sources WHERE id=j.source_id AND owner_id=actor.id AND revision=j.expected_revision AND status='active' AND deleted_at IS NULL AND NOT refresh_paused AND kind='subscription_url') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='source_sync_fail' THEN
   PERFORM source_refresh_finish_v1(v_job,FALSE,CASE WHEN p_input->>'code' IN('forbidden','storage_unavailable') THEN p_input->>'code' END,v_now);
   UPDATE source_sync_jobs SET state=CASE WHEN (p_input->>'cancelled')::BOOLEAN THEN 'cancelled' ELSE 'failed' END,finished_at=v_now,error_code=p_input->>'code',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=j.id;
   UPDATE source_remote SET checked_at=v_now,last_error=p_input->>'code' WHERE source_id=j.source_id AND EXISTS(SELECT 1 FROM sources WHERE id=j.source_id AND revision=j.expected_revision AND status='active' AND deleted_at IS NULL AND NOT refresh_paused) AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=j.source_id AND rs.generation=j.refresh_generation AND rs.status='active'));
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) SELECT j.id,src.owner_id,CASE WHEN (p_input->>'cancelled')::BOOLEAN THEN 'source.sync_cancelled' ELSE 'source.sync_failed' END,src.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,j.id FROM sources src WHERE src.id=j.source_id ON CONFLICT(id) DO NOTHING;
  END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;
REVOKE ALL ON FUNCTION source_sync_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_sync_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON source_remote,source_sync_jobs,source_fetch_attempts TO service_role;
  GRANT USAGE,SELECT ON SEQUENCE source_sync_jobs_ordinal_seq TO service_role;
  GRANT EXECUTE ON FUNCTION source_sync_v1(TEXT,JSONB,TEXT) TO service_role;
 END IF;
END $roles$;
