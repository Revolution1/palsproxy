-- Complete existing source operations for node-backed sources; retain common authorization and lifecycle rules.

CREATE OR REPLACE FUNCTION source_impact_v1(p_id TEXT,p_node TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object('revision',s.revision,'managed_nodes',(SELECT count(*) FROM source_managed_nodes WHERE source_id=s.id),
 'dependencies',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',sub.id,'owner_id',sub.owner_id,'revision',sub.revision,'status',sub.status,'fixed',CASE WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND j->'selector'->>'mode'='fixed' AND (p_node IS NULL OR j->'selector'->'node_ids' ? p_node)) THEN 1 ELSE 0 END) ORDER BY sub.id),'[]'::JSONB)::TEXT FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND (p_node IS NULL OR j->'selector'->>'mode' IN('all','rules') OR j->'selector'->'node_ids' ? p_node))),
 'jobs',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',j.id,'state',j.state) ORDER BY j.id),'[]'::JSONB)::TEXT FROM source_sync_jobs j WHERE j.source_id=s.id AND j.state IN('queued','running')))
 FROM sources s WHERE s.id=p_id AND s.deleted_at IS NULL;
$fn$;

CREATE OR REPLACE FUNCTION source_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;v_id TEXT:=p_input->>'id';v_action TEXT:=p_input->>'action';snapshot JSONB;own JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='source_lifecycle' OR COALESCE((p_input->>'writing')::BOOLEAN,FALSE) THEN 'sources:write' ELSE 'sources:read' END,'sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 snapshot:=source_impact_v1(v_id,p_input->>'node_id');
 IF p_action='source_impact' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO own FROM(SELECT sub.id,sub.name,sub.status FROM subscriptions sub WHERE sub.owner_id=actor.id AND EXISTS(SELECT 1 FROM jsonb_array_elements((snapshot->>'dependencies')::JSONB) d WHERE d->>'id'=sub.id) AND (k.id IS NULL OR (k.scopes::JSONB ? 'subscriptions:read' AND k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? sub.id)) ORDER BY sub.id LIMIT 50)t;
  RETURN jsonb_build_object('data',jsonb_build_object('snapshot',snapshot,'own',own));
 END IF;
 IF p_action<>'source_lifecycle' OR v_action NOT IN('pause_refresh','resume_refresh','pause_distribution','resume_distribution','archive','restore','delete') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF s.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR snapshot IS DISTINCT FROM p_input->'snapshot' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF v_action IN('pause_refresh','resume_refresh') AND s.kind<>'subscription_url' THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
 UPDATE sources SET refresh_paused=CASE v_action WHEN 'pause_refresh' THEN TRUE WHEN 'resume_refresh' THEN FALSE ELSE refresh_paused END,distribution_paused=CASE v_action WHEN 'pause_distribution' THEN TRUE WHEN 'resume_distribution' THEN FALSE ELSE distribution_paused END,status=CASE v_action WHEN 'archive' THEN 'archived' WHEN 'restore' THEN 'active' ELSE status END,deleted_at=CASE WHEN v_action='delete' THEN v_time ELSE deleted_at END,revision=revision+1 WHERE id=v_id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,s.owner_id,'source.sync_cancelled',v_id,v_time,j.id FROM source_sync_jobs j WHERE j.source_id=v_id AND j.state IN('queued','running') ON CONFLICT(id) DO NOTHING;
 UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_state_changed',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_id AND state IN('queued','running');
 IF v_action NOT IN('pause_distribution','resume_distribution') THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.'||v_action,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN IF SQLERRM IN('source_quarantined','source_governance_review_required') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_governance_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_source sources%ROWTYPE;quarantine BOOLEAN:=p_input->'input'->>'action'='quarantine';page JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'site:manage');IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='source_governance_list' THEN
  WITH candidates AS(
   SELECT s.id,s.name,s.owner_id,m.display_name AS owner_name,s.kind,s.visibility,s.status,s.revision,s.refresh_paused,s.distribution_paused,r.last_error AS error_code,CASE WHEN g.state IS NULL THEN NULL ELSE jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at) END AS governance,COALESCE(g.state,'clear') AS governance_state,
   CASE WHEN g.state='quarantined' THEN 'quarantined' WHEN g.state='review' THEN 'review' WHEN s.status='active' AND EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND rs.status='blocked') THEN 'refresh_blocked' WHEN s.status='active' AND r.last_error IS NOT NULL THEN 'sync_failed' WHEN s.status='active' AND s.kind='subscription_url' AND NOT s.refresh_paused AND r.last_success_at IS NULL THEN 'awaiting_first_sync' END AS attention
   FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.deleted_at IS NULL AND s.id>COALESCE(p_input->>'cursor','')
   AND (COALESCE(p_input->>'q','')='' OR strpos(lower(s.name),lower(p_input->>'q'))>0 OR strpos(lower(m.display_name),lower(p_input->>'q'))>0) AND (COALESCE(p_input->>'source_id','')='' OR s.id=p_input->>'source_id')
  ) SELECT COALESCE(jsonb_agg(to_jsonb(t)-'governance_state'-'attention' ORDER BY t.id),'[]'::JSONB) INTO page FROM(SELECT * FROM candidates WHERE (COALESCE(p_input->>'state','')='' OR governance_state=p_input->>'state') AND (COALESCE(p_input->>'attention','')='' OR (p_input->>'attention'='any' AND attention IS NOT NULL) OR attention=p_input->>'attention') ORDER BY id LIMIT 51)t;
  RETURN jsonb_build_object('data',jsonb_build_object('items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN page->49->>'id' END));
 END IF;
 IF p_action<>'source_governance_update' OR p_input->'input'->>'action' NOT IN('quarantine','release') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO v_source FROM sources WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR quarantine=EXISTS(SELECT 1 FROM source_governance WHERE source_id=v_source.id AND state='quarantined') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 UPDATE sources SET refresh_paused=TRUE,distribution_paused=TRUE,revision=revision+1 WHERE id=v_source.id;
 INSERT INTO source_governance VALUES(v_source.id,CASE WHEN quarantine THEN 'quarantined' ELSE 'review' END,p_input->'input'->>'reason',v_source.snapshot_id,actor.id,v_now) ON CONFLICT(source_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,snapshot_id=excluded.snapshot_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,v_source.owner_id,'source.sync_cancelled',v_source.id,v_time,j.id FROM source_sync_jobs j WHERE j.source_id=v_source.id AND j.state IN('queued','running') ON CONFLICT(id) DO NOTHING;
 UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_quarantined',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_source.id AND state IN('queued','running');
 PERFORM source_refresh_reconcile_v1(v_source.id,v_now);
 UPDATE subscription_generation_state SET status='pending',checked_revision=NULL,checked_at=NULL,error_code=NULL,fingerprint=NULL,output_ciphertext=NULL,lease_token=NULL,lease_revision=NULL,lease_until=0,due_at=0 WHERE subscription_id IN(SELECT sub.id FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=v_source.id);
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_source.id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN quarantine THEN 'source.quarantined' ELSE 'source.quarantine_released' END,v_source.id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_usage_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;target JSONB;targets JSONB;members_json JSONB;summary JSONB;budget JSONB;graph JSONB;effective JSONB;items JSONB:='[]';page JSONB;v_group TEXT;v_count BIGINT;ready BOOLEAN;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_usage_list','source_usage_summaries') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sharing:usage:read');IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 targets:=CASE WHEN p_action='source_usage_list' THEN jsonb_build_array(jsonb_build_object('id',p_input->>'id')) ELSE p_input->'sources' END;
 IF jsonb_array_length(targets) NOT BETWEEN 1 AND 50 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 FOR target IN SELECT value FROM jsonb_array_elements(targets) LOOP
  SELECT * INTO s FROM sources WHERE id=target->>'id' AND owner_id=actor.id AND deleted_at IS NULL AND (p_action='source_usage_list' OR revision=(target->>'revision')::INTEGER) FOR SHARE;
  IF NOT FOUND OR (k.id IS NOT NULL AND NOT k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) THEN RETURN jsonb_build_object('error',CASE WHEN p_action='source_usage_list' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  SELECT COALESCE(jsonb_agg(m),'[]'::JSONB) INTO members_json FROM source_usage_members_v1(s.id) m;
  SELECT jsonb_build_object('source_kind',s.kind,'source_revision',s.revision,'visibility',s.visibility,'source_status',s.status,'distribution_paused',s.distribution_paused,'node_count',CASE WHEN s.kind='managed' THEN (SELECT count(*) FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=s.id AND n.archived_at IS NULL AND n.paused=0) ELSE (SELECT jsonb_array_length(safe_nodes) FROM source_snapshots WHERE id=s.snapshot_id AND source_id=s.id) END,'last_distributed_at',max((m->>'last_distributed_at')::BIGINT),'total_members',count(*),'bound_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0),'distributed_members',count(*) FILTER(WHERE (m->>'distribution_count')::BIGINT>0),'bound_never_distributed_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0 AND (m->>'distribution_count')::BIGINT=0),'active_subscriptions',COALESCE(sum((m->>'active_subscriptions')::BIGINT),0),'paused_subscriptions',COALESCE(sum((m->>'paused_subscriptions')::BIGINT),0)) INTO summary FROM jsonb_array_elements(members_json) m;
  budget:=NULL;
  IF s.kind<>'managed' THEN
  SELECT g.id INTO v_group FROM source_limit_bindings b JOIN source_limit_groups g ON g.id=b.group_id WHERE b.source_id=s.id AND g.owner_id=actor.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  WITH RECURSIVE reachable(id) AS(SELECT v_group UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key)
  SELECT jsonb_agg(to_jsonb(t)) INTO graph FROM(SELECT g.* FROM reachable r JOIN source_limit_groups g ON g.id=r.id ORDER BY g.id LIMIT 10001)t;
  IF jsonb_array_length(graph)>10000 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  SELECT jsonb_build_object('enabled',bool_or((g->>'enabled')::INTEGER=1),'max_unique_ips',COALESCE(min((g->>'max_unique_ips')::INTEGER) FILTER(WHERE (g->>'enabled')::INTEGER=1),min((g->>'max_unique_ips')::INTEGER)),'window_seconds',max((g->>'window_seconds')::INTEGER)) INTO effective FROM jsonb_array_elements(graph) g;
  SELECT count(DISTINCT ip_key) INTO v_count FROM source_ip_issues WHERE group_id IN(SELECT g->>'id' FROM jsonb_array_elements(graph) g) AND last_issued_at>v_now-(effective->>'window_seconds')::INTEGER;
  ready:=NOT EXISTS(SELECT 1 FROM sources src LEFT JOIN source_limit_index i ON i.source_id=src.id WHERE src.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>src.snapshot_id OR i.identity_version<>2));
  budget:=effective||jsonb_build_object('observed_at',v_now,'active_ip_count',v_count,'index_ready',ready,'capacity',CASE WHEN NOT ready THEN 'index_pending' WHEN NOT (effective->>'enabled')::BOOLEAN THEN 'unlimited' WHEN v_count>=(effective->>'max_unique_ips')::INTEGER THEN 'full' ELSE 'available' END,'window_start',v_now-(effective->>'window_seconds')::INTEGER);
  END IF;
  IF p_action='source_usage_list' THEN
   SELECT COALESCE(jsonb_agg(m ORDER BY m->>'member_id'),'[]'::JSONB) INTO page FROM(SELECT m FROM jsonb_array_elements(members_json) m WHERE m->>'member_id'>COALESCE(p_input->>'cursor','') ORDER BY m->>'member_id' LIMIT 51)t;
   RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'summary',summary,'budget',budget,'items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN page->49->>'member_id' END));
  END IF;
  items:=items||jsonb_build_array(jsonb_build_object('source_id',s.id,'summary',summary,'budget',budget));
 END LOOP;
 RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'items',items));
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
