CREATE FUNCTION source_impact_v1(p_id TEXT,p_node TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object('revision',s.revision,'managed_nodes',0,
 'dependencies',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',sub.id,'owner_id',sub.owner_id,'revision',sub.revision,'status',sub.status,'fixed',CASE WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND j->'selector'->>'mode'='fixed' AND (p_node IS NULL OR j->'selector'->'node_ids' ? p_node)) THEN 1 ELSE 0 END) ORDER BY sub.id),'[]'::JSONB)::TEXT FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND (p_node IS NULL OR j->'selector'->>'mode' IN('all','rules') OR j->'selector'->'node_ids' ? p_node))),
 'jobs',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',j.id,'state',j.state) ORDER BY j.id),'[]'::JSONB)::TEXT FROM source_sync_jobs j WHERE j.source_id=s.id AND j.state IN('queued','running')))
 FROM sources s WHERE s.id=p_id AND s.deleted_at IS NULL AND s.kind IN('manual','subscription_url');
$fn$;
CREATE FUNCTION source_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;v_id TEXT:=p_input->>'id';v_action TEXT:=p_input->>'action';snapshot JSONB;own JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='source_lifecycle' OR COALESCE((p_input->>'writing')::BOOLEAN,FALSE) THEN 'sources:write' ELSE 'sources:read' END,'sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF s.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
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
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.'||v_action,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN IF SQLERRM IN('source_quarantined','source_governance_review_required') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;
REVOKE ALL ON FUNCTION source_impact_v1(TEXT,TEXT),source_lifecycle_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_impact_v1(TEXT,TEXT),source_lifecycle_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_impact_v1(TEXT,TEXT),source_lifecycle_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
