CREATE FUNCTION admin_summary_v1(p_action TEXT,x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));result JSONB;cfg usage_policy%ROWTYPE;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'site:manage');
 IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='usage_policy_update' THEN
  UPDATE usage_policy SET sources_per_member=(x->'input'->>'sources_per_member')::BIGINT, subscriptions_per_member=(x->'input'->>'subscriptions_per_member')::BIGINT, refresh_minutes=(x->'input'->>'refresh_minutes')::BIGINT, concurrent_builds=(x->'input'->>'concurrent_builds')::BIGINT, daily_builds=(x->'input'->>'daily_builds')::BIGINT, daily_fetches=(x->'input'->>'daily_fetches')::BIGINT, daily_scripts=(x->'input'->>'daily_scripts')::BIGINT, daily_requests=(x->'input'->>'daily_requests')::BIGINT, content_bytes=(x->'input'->>'content_bytes')::BIGINT,revision=revision+1 WHERE id=1 AND revision=(x->>'revision')::INTEGER;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(x->>'audit_id',actor.id,'site.usage_updated','instance',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p->>'request_id');
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='usage_policy_read' THEN
  SELECT * INTO cfg FROM usage_policy WHERE id=1;
  SELECT jsonb_build_object('policy',to_jsonb(cfg)-'id','sampled_at',v_now,'usage',jsonb_build_object(
   'content_bytes',stored_content_bytes_v1(),
   'build_leases',(SELECT count(*) FROM subscription_generation_state WHERE lease_until>v_now),
   'sources',(SELECT count(*) FROM sources WHERE kind<>'managed' AND deleted_at IS NULL),
   'subscriptions',(SELECT count(*) FROM subscriptions),
   'max_sources_per_member',COALESCE((SELECT max(n) FROM(SELECT count(*) n FROM sources WHERE kind<>'managed' AND deleted_at IS NULL GROUP BY owner_id)q),0),
   'max_subscriptions_per_member',COALESCE((SELECT max(n) FROM(SELECT count(*) n FROM subscriptions GROUP BY owner_id)q),0),
   'builds',COALESCE((SELECT admitted FROM usage_daily WHERE day=v_now/86400 AND metric='builds'),0),'fetches',COALESCE((SELECT admitted FROM usage_daily WHERE day=v_now/86400 AND metric='fetches'),0),'scripts',COALESCE((SELECT admitted FROM usage_daily WHERE day=v_now/86400 AND metric='scripts'),0),'requests',COALESCE((SELECT admitted FROM usage_daily WHERE day=v_now/86400 AND metric='requests'),0))) INTO result;
 ELSIF p_action='admin_overview' THEN
  WITH machines_view AS MATERIALIZED(
   SELECT m.id,m.name,m.owner_id,owner.display_name AS owner_name,
   CASE WHEN m.enrollment_state<>'paired' THEN m.enrollment_state
    WHEN extract(epoch FROM m.last_received_at::TIMESTAMPTZ)<v_now-90 THEN 'stale'
    WHEN m.last_received_at IS NULL OR extract(epoch FROM m.last_received_at::TIMESTAMPTZ)>v_now OR m.heartbeat IS NULL THEN 'waiting'
    WHEN m.heartbeat->>'sampled_at' IS NULL OR extract(epoch FROM (m.heartbeat->>'sampled_at')::TIMESTAMPTZ)>v_now OR extract(epoch FROM (m.heartbeat->>'sampled_at')::TIMESTAMPTZ)<v_now-90 THEN 'stale'
    WHEN m.heartbeat->>'core_state'='failed' THEN 'failed'
    WHEN m.heartbeat->>'core_state'='not_configured' THEN 'diagnostic'
    WHEN (m.heartbeat->>'applied_revision')::BIGINT<>m.desired_revision THEN 'applying'
    WHEN m.heartbeat->>'core_state'='running' THEN 'reported'
    WHEN m.heartbeat->>'core_state'='stopped' AND NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.machine_id=m.id AND n.archived_at IS NULL AND n.paused=0) THEN 'idle' ELSE 'waiting' END AS state
   FROM machine_runtime m JOIN members owner ON owner.id=m.owner_id
  ), tasks AS MATERIALIZED(
   SELECT j.id,'sync'::TEXT AS kind,s.name,m.display_name AS owner_name,j.state,j.started_at,j.finished_at,j.error_code FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id
   UNION ALL SELECT g.subscription_id,'generation',s.name,m.display_name,CASE WHEN g.lease_until>v_now THEN 'running' ELSE g.status END,NULL,floor(extract(epoch FROM g.checked_at::TIMESTAMPTZ))::BIGINT,g.error_code FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id
   UNION ALL SELECT id,'script',NULL,NULL,CASE WHEN state='running' AND started_at<v_now-300 THEN 'unknown' ELSE state END,started_at,finished_at,error_code FROM script_execution_runs WHERE started_at>=v_now-604800
  ), attention_tasks AS MATERIALIZED(SELECT * FROM tasks WHERE state IN('failed','unknown') AND (kind<>'sync' OR finished_at>=v_now-86400)),
  source_candidates AS(
   SELECT s.id,s.name,m.display_name AS owner_name,CASE WHEN g.state='quarantined' THEN 'quarantined' WHEN g.state='review' THEN 'review' WHEN s.status='active' AND EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND rs.status='blocked') THEN 'refresh_blocked' WHEN s.status='active' AND r.last_error IS NOT NULL THEN 'sync_failed' WHEN s.status='active' AND s.kind='subscription_url' AND NOT s.refresh_paused AND r.last_success_at IS NULL THEN 'awaiting_first_sync' END AS reason
   FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.deleted_at IS NULL
  ), attention_sources AS MATERIALIZED(SELECT * FROM source_candidates WHERE reason IS NOT NULL)
  SELECT jsonb_build_object('sampled_at',v_now,
   'active_members',(SELECT count(*) FROM members WHERE status='active'),'suspended_members',(SELECT count(*) FROM members WHERE status='suspended'),
   'active_invitations',(SELECT count(*) FROM invitations WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at>v_now AND (actor.role='owner' OR created_by=actor.id)),
   'sources',(SELECT count(*) FROM sources WHERE deleted_at IS NULL),'subscriptions',(SELECT count(*) FROM subscriptions),'machines',(SELECT count(*) FROM machines),'paired_machines',(SELECT count(*) FROM machines WHERE enrollment_state='paired'),
   'sync_pending',(SELECT count(*) FROM source_sync_jobs WHERE state IN('queued','running')),'sync_failed_24h',(SELECT count(*) FROM source_sync_jobs WHERE state='failed' AND finished_at>=v_now-86400),
   'recent_failures',(SELECT COALESCE(jsonb_agg(to_jsonb(q)),'[]'::JSONB) FROM(SELECT j.id,s.name AS source_name,m.display_name AS owner_name,j.finished_at,j.error_code FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id WHERE j.state='failed' AND j.finished_at>=v_now-86400 ORDER BY j.finished_at DESC,j.id DESC LIMIT 5)q),
   'source_attention',jsonb_build_object('count',(SELECT count(*) FROM attention_sources),'items',(SELECT COALESCE(jsonb_agg(to_jsonb(q)),'[]'::JSONB) FROM(SELECT * FROM attention_sources ORDER BY CASE reason WHEN 'quarantined' THEN 0 WHEN 'review' THEN 1 WHEN 'refresh_blocked' THEN 2 WHEN 'sync_failed' THEN 3 ELSE 4 END,id LIMIT 5)q)),
   'operation_attention',jsonb_build_object('counts',jsonb_build_object('sync',(SELECT count(*) FROM attention_tasks WHERE kind='sync'),'generation',(SELECT count(*) FROM attention_tasks WHERE kind='generation'),'script',(SELECT count(*) FROM attention_tasks WHERE kind='script')),'items',(SELECT COALESCE(jsonb_agg(to_jsonb(q)),'[]'::JSONB) FROM(SELECT * FROM attention_tasks ORDER BY CASE state WHEN 'unknown' THEN 0 ELSE 1 END,COALESCE(finished_at,started_at,0) DESC,kind,id LIMIT 5)q)),
   'machine_attention',jsonb_build_object('count',(SELECT count(*) FROM machines_view WHERE state NOT IN('reported','idle')),'items',(SELECT COALESCE(jsonb_agg(to_jsonb(q)),'[]'::JSONB) FROM(SELECT * FROM machines_view WHERE state NOT IN('reported','idle') ORDER BY CASE state WHEN 'failed' THEN 0 WHEN 'stale' THEN 1 WHEN 'applying' THEN 2 ELSE 3 END,id LIMIT 5)q))) INTO result;
 ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION admin_summary_v1(TEXT,JSONB) FROM PUBLIC;
DO $$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION admin_summary_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION admin_summary_v1(TEXT,JSONB) TO service_role;END IF;
END $$;
