ALTER TABLE source_remote ADD COLUMN refresh_route TEXT NOT NULL DEFAULT 'direct' CHECK(refresh_route IN ('direct','cn'));
ALTER TABLE source_remote ADD COLUMN retry_after_until BIGINT;

CREATE OR REPLACE FUNCTION source_read_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_key TEXT;
 member_catalog BOOLEAN := p->>'kind' IN ('session','key') AND COALESCE((p_input->>'member_catalog')::BOOLEAN,FALSE);
BEGIN
 IF p_action NOT IN('sources_list','source_snapshot') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 -- The catalog and built-in redacted preview follow current member access.
 -- Only the current active snapshot can be used by the preview.
 IF member_catalog THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSIF p->>'kind'='subscription_generation' THEN SELECT * INTO actor FROM generation_actor_v1(p);ELSIF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE
 SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');
 END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' AND NOT member_catalog THEN v_key:=p->>'key_id';END IF;
 IF p_action='source_snapshot' THEN
  SELECT jsonb_build_object('id',n.id,'sealed_nodes',n.sealed_nodes,'safe_nodes',n.safe_nodes::TEXT) INTO result
  FROM source_snapshots n JOIN sources s ON s.id=n.source_id
  WHERE s.id=p_input->>'source_id' AND n.id=p_input->>'snapshot_id'
    AND (NOT member_catalog OR (n.id=s.snapshot_id AND s.status='active' AND NOT s.distribution_paused)) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id ELSE source_visible_v1(s,actor.id,v_key) END);
 ELSE
  WITH page AS MATERIALIZED(
   SELECT s.*,m.display_name,CASE WHEN s.kind='managed' THEN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',ni.id,'name',ni.name,'protocol',CASE ni.protocol WHEN 'shadowsocks' THEN 'ss' ELSE ni.protocol END) ORDER BY ni.id),'[]'::JSONB) FROM source_managed_nodes mb JOIN node_instances ni ON ni.id=mb.node_id WHERE mb.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0) ELSE n.safe_nodes END AS safe_nodes FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id
   WHERE (s.kind='managed' OR n.id IS NOT NULL) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id ELSE source_visible_v1(s,actor.id,v_key) END)
   AND (CASE WHEN p_input->>'id' IS NULL THEN s.id>COALESCE(p_input->>'cursor','') ELSE s.id=p_input->>'id' END)
   AND (p_input->>'owner_id' IS NULL OR s.owner_id=p_input->>'owner_id')
   AND (p_input->>'q' IS NULL OR strpos(lower(s.name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'kind' IS NULL OR s.kind=p_input->>'kind')
   AND (p_input->>'status' IS NULL OR s.status=p_input->>'status')
   AND (COALESCE(p_input->>'view','all') NOT IN('mine','shared') OR s.owner_id=actor.id)
   AND (COALESCE(p_input->>'view','all')<>'friends' OR s.owner_id<>actor.id)
   AND (COALESCE(p_input->>'view','all') NOT IN('shared','visible_shared') OR (s.visibility<>'private' AND s.status='active'))
   ORDER BY s.id LIMIT 51
  ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'owner_id',s.owner_id,'owner_name',s.display_name,'name',s.name,'kind',s.kind,'purposes',s.purposes,'sharing',s.sharing,'record',CASE WHEN s.kind='managed' THEN (SELECT machine.record::JSONB FROM machine_managed_sources link JOIN machines machine ON machine.id=link.machine_id AND machine.owner_id=s.owner_id WHERE link.source_id=s.id) ELSE s.record END,'status',s.status,'revision',s.revision,'snapshot_id',s.snapshot_id,'created_at',s.created_at,'refresh_paused',s.refresh_paused,'distribution_paused',s.distribution_paused,'managed_machine_id',(SELECT machine_id FROM machine_managed_sources WHERE source_id=s.id),'remote',(SELECT
   -- The live panel validates remote strictly while the database is upgraded.
   CASE WHEN p_input->>'include_refresh_route'='true' THEN jsonb_build_object('refresh_route',r.refresh_route) ELSE '{}'::jsonb END ||
   jsonb_build_object('last_success_at',r.last_success_at,'usage',r.subscription_usage,'checked_at',r.checked_at,'last_error',r.last_error,'format',r.format,'input_format',r.input_format,'header_names',r.header_names,'sync',(SELECT jsonb_build_object('id',j.id,'state',CASE WHEN j.state='running' AND j.lease_until<=extract(epoch FROM clock_timestamp()) THEN 'queued' ELSE j.state END,'created_at',j.created_at,'started_at',j.started_at,'finished_at',j.finished_at,'error_code',j.error_code,'eligible_at',CASE WHEN j.state='queued' AND j.refresh_generation IS NOT NULL THEN (SELECT CASE WHEN a.attempted_at+u.refresh_minutes*60>extract(epoch FROM clock_timestamp()) THEN a.attempted_at+u.refresh_minutes*60 ELSE NULL END FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=s.id) ELSE NULL END) FROM source_sync_jobs j WHERE j.source_id=s.id ORDER BY j.created_at DESC,j.ordinal DESC LIMIT 1)) || COALESCE((SELECT jsonb_build_object('refresh',jsonb_build_object('interval_seconds',CASE WHEN rs.status='disabled' THEN NULL ELSE rs.interval_seconds END,'status',rs.status,'authorization',CASE WHEN rs.delegate_key_id IS NULL THEN 'owner' ELSE 'key' END,'next_run_at',rs.next_run_at,'last_attempt_at',rs.last_attempt_at,'consecutive_failures',rs.consecutive_failures,'blocked_reason',rs.blocked_reason)) FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) FROM source_remote r WHERE r.source_id=s.id),'nodes',(SELECT COALESCE(jsonb_agg(node.value || CASE WHEN meta.node_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('metadata',(jsonb_build_object('region',meta.region,'tags',meta.tags) || CASE WHEN meta.blocked_hostnames='[]'::JSONB THEN '{}'::JSONB ELSE jsonb_build_object('blocked_hostnames',meta.blocked_hostnames) END)) END ORDER BY node.ordinality),'[]'::JSONB) FROM jsonb_array_elements(s.safe_nodes) WITH ORDINALITY node(value,ordinality) LEFT JOIN source_node_metadata meta ON meta.source_id=s.id AND meta.node_id=node.value->>'id')) || COALESCE((SELECT jsonb_build_object('governance',jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at)) FROM source_governance g WHERE g.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) || CASE WHEN s.kind='managed' THEN jsonb_build_object('managed_ready', EXISTS(
    SELECT 1 FROM source_managed_nodes b JOIN node_instances ni ON ni.id=b.node_id JOIN machine_runtime mr ON mr.id=ni.machine_id
    JOIN node_config_versions cv ON cv.node_id=ni.id AND cv.sealed=1
      AND cv.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=ni.id AND sealed=1)
    JOIN node_version_members a ON a.node_id=ni.id AND a.revision=cv.revision AND a.member_id=actor.id
    WHERE b.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0 AND mr.owner_id=s.owner_id AND mr.enrollment_state='paired'
      AND mr.last_received_at BETWEEN to_char((statement_timestamp()-interval '90 seconds') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        AND to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      AND mr.heartbeat::JSONB->>'core_state'='running' AND (mr.heartbeat::JSONB->>'applied_revision')::BIGINT=mr.desired_revision
  )) ELSE '{}'::JSONB END ORDER BY s.id),'[]'::JSONB) INTO result FROM page s;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_sync_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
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
  WITH history AS (
   SELECT 'event:'||e.id AS id,'operation' AS kind,e.action,e.created_at_order AS created_at,NULL::TEXT AS state,NULL::TEXT AS error_code FROM audit_events e WHERE e.resource_id=v_id AND e.action LIKE 'source.%' AND NOT EXISTS(SELECT 1 FROM source_sync_jobs sj WHERE sj.id=e.id)
   UNION ALL SELECT 'sync:'||sj.id,'sync','source.sync_'||sj.state,to_char(to_timestamp(sj.finished_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),sj.state,sj.error_code FROM source_sync_jobs sj WHERE sj.source_id=v_id AND sj.state IN('succeeded','failed','cancelled')
  ),page AS(SELECT * FROM history h WHERE COALESCE(p_input->>'time','')='' OR (h.created_at,h.id)<(p_input->>'time',p_input->>'key') ORDER BY h.created_at DESC,h.id DESC LIMIT 51)
  SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page.created_at DESC,page.id DESC),'[]'::JSONB) INTO result FROM page;
 ELSIF p_action='source_remote' THEN
  SELECT jsonb_build_object('refresh_route',r.refresh_route,'retry_after_until',r.retry_after_until,'sealed_url',r.sealed_url,'input_format',r.input_format,'sealed_headers',r.sealed_headers) INTO result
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
  IF NOT FOUND OR (v_job IS NOT NULL AND s.refresh_paused) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'headers' IS NOT NULL THEN
   IF p_input->'headers'->>'snapshotId' IS DISTINCT FROM s.snapshot_id THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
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
  IF v_job IS NOT NULL THEN
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,created_at)
    VALUES(v_job->>'id',v_id,s.revision+1,'queued',v_job->>'authorization_sealed',v_now);
  END IF;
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
  IF NOT (j.state='queued' OR (j.state='running' AND j.lease_until<=v_now)) OR (
    j.refresh_generation IS NOT NULL AND j.state='queued' AND NOT COALESCE((p_input->>'requested_by_owner')::BOOLEAN,FALSE)
    AND EXISTS(SELECT 1 FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=j.source_id AND a.attempted_at+u.refresh_minutes*60>v_now)
  ) THEN RETURN jsonb_build_object('data',NULL);END IF;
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
   UPDATE source_remote SET retry_after_until=COALESCE((p_input->>'retryUntil')::BIGINT,retry_after_until),checked_at=v_now,last_error=p_input->>'code' WHERE source_id=j.source_id AND EXISTS(SELECT 1 FROM sources WHERE id=j.source_id AND revision=j.expected_revision AND status='active' AND deleted_at IS NULL AND NOT refresh_paused) AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=j.source_id AND rs.generation=j.refresh_generation AND rs.status='active'));
   IF FOUND AND p_input->>'retryUntil' IS NOT NULL THEN
    UPDATE source_refresh_schedules SET next_run_at=GREATEST(next_run_at,(p_input->>'retryUntil')::BIGINT)
     WHERE source_id=j.source_id AND status='active' AND next_run_at IS NOT NULL;
   END IF;
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) SELECT j.id,src.owner_id,CASE WHEN (p_input->>'cancelled')::BOOLEAN THEN 'source.sync_cancelled' ELSE 'source.sync_failed' END,src.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,j.id FROM sources src WHERE src.id=j.source_id ON CONFLICT(id) DO NOTHING;
  END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_write_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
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
 SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 IF p_action='source_create' THEN
  IF v_source->>'kind' NOT IN('manual','subscription_url') OR v_source->>'owner_id' IS DISTINCT FROM actor.id OR v_source->>'id' IS DISTINCT FROM v_id OR v_source->>'snapshot_id' IS DISTINCT FROM v_snapshot->>'id' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM sources WHERE owner_id=actor.id AND kind<>'managed' AND deleted_at IS NULL)>=cfg.sources_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF v_source->>'kind'='subscription_url' AND (p_input->>'sealed_url' IS NULL OR p_input->'job'->>'source_id' IS DISTINCT FROM v_id OR p_input->'job'->>'authorization_sealed' IS NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,status,snapshot_id,created_at)
   VALUES(v_id,actor.id,v_source->>'name',v_source->>'kind',v_source->'sharing'->>'visibility',v_source->'sharing',v_source->'record','active',v_snapshot->>'id',v_source->>'created_at');
  INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES(v_id,actor.id,(v_policy->>'enabled')::BOOLEAN::INTEGER,(v_policy->>'max_unique_ips')::INTEGER,(v_policy->>'window_seconds')::INTEGER);
  INSERT INTO source_limit_bindings VALUES(v_id,v_id);
  FOR v_group IN SELECT value FROM jsonb_array_elements(v_source->'sharing'->'groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM member_groups WHERE created_by=actor.id AND id=v_group->>'id' AND status='active' FOR SHARE) THEN RAISE EXCEPTION 'revision_conflict';END IF;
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
  IF v_source->'remote'->'refresh'->>'interval_seconds' IS NOT NULL THEN PERFORM source_refresh_configure_v1(p,v_id,(v_source->'remote'->'refresh'->>'interval_seconds')::INTEGER,v_now);END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'edit'->>'action'='source.node_added' THEN
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'remote' IS NOT NULL THEN
  UPDATE source_remote SET refresh_route=COALESCE(p_input->'remote'->>'route','direct'),retry_after_until=NULL,sealed_url=COALESCE(p_input->'remote'->>'sealedUrl',sealed_url),sealed_headers=COALESCE(p_input->'remote'->>'sealedHeaders',sealed_headers),header_names=COALESCE(p_input->'remote'->'headerNames',header_names),format=p_input->'remote'->>'format',subscription_usage=p_input->'remote'->'usage',last_success_at=v_now,checked_at=v_now,last_error=NULL WHERE source_id=v_id;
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
END $function$;
