CREATE TABLE operation_control_receipts(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,created_at BIGINT NOT NULL);
CREATE INDEX operation_control_receipts_time ON operation_control_receipts(created_at);
CREATE FUNCTION operations_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));page JSONB;result JSONB;v_count BIGINT;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p_input->'principal',v_now,'site:manage');
 IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='operations_receipt' THEN
  SELECT jsonb_build_object('request_hash',request_hash) INTO result FROM operation_control_receipts WHERE id=p_input->>'id' AND created_at>=v_now-604800;
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='operations_list' THEN
  WITH tasks AS(
   SELECT j.id,'sync'::TEXT AS kind,s.name,m.display_name AS owner_name,j.state,j.expected_revision AS revision,j.started_at,j.finished_at,j.error_code,j.state IN('queued','running') AS can_cancel,FALSE AS can_retry FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id JOIN members m ON m.id=s.owner_id
   UNION ALL SELECT g.subscription_id,'generation',s.name,m.display_name,CASE WHEN g.lease_until>v_now THEN 'running' ELSE g.status END,s.revision,NULL,floor(extract(epoch FROM g.checked_at::TIMESTAMPTZ))::BIGINT,g.error_code,FALSE,g.status='failed' AND g.lease_until<=v_now AND s.status='active' AND m.status='active' FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id
   UNION ALL SELECT id,'script',NULL,NULL,CASE WHEN state='running' AND started_at<v_now-300 THEN 'unknown' ELSE state END,NULL,started_at,finished_at,error_code,FALSE,FALSE FROM script_execution_runs WHERE started_at>=v_now-604800
  ) SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY kind,id),'[]'::JSONB) INTO page FROM(
   SELECT * FROM tasks WHERE (COALESCE(p_input->>'kind','')='' OR kind=p_input->>'kind') AND kind||':'||id>COALESCE(p_input->>'cursor','') AND (COALESCE(p_input->>'task_id','')='' OR id=p_input->>'task_id') AND (COALESCE(p_input->>'state','')='' OR (p_input->>'state'='attention' AND state IN('failed','unknown') AND (kind<>'sync' OR finished_at>=v_now-86400)) OR state=p_input->>'state') ORDER BY kind,id LIMIT 51
  )t;
  RETURN jsonb_build_object('data',jsonb_build_object('sampled_at',v_now,'agents',NULL,'items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN (page->49->>'kind')||':'||(page->49->>'id') END));
 ELSIF p_action<>'operations_act' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_input->>'kind'='sync' AND p_input->'input'->>'action'='cancel' THEN
  UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='operation_cancelled',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=p_input->>'id' AND state IN('queued','running');
 ELSIF p_input->>'kind'='generation' AND p_input->'input'->>'action'='retry' AND (p_input->'input'->>'revision')::INTEGER>0 THEN
  UPDATE subscription_generation_state g SET status='pending',due_at=0,error_code=NULL,requested_at=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),requested_revision=(p_input->'input'->>'revision')::INTEGER WHERE subscription_id=p_input->>'id' AND g.status='failed' AND lease_until<=v_now AND EXISTS(SELECT 1 FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.id=g.subscription_id AND s.revision=(p_input->'input'->>'revision')::INTEGER AND s.status='active' AND m.status='active');
 ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count<>1 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 DELETE FROM operation_control_receipts WHERE id IN(SELECT id FROM operation_control_receipts WHERE created_at<v_now-604800 ORDER BY created_at,id LIMIT (p_input->>'retention_limit')::INTEGER);
 INSERT INTO operation_control_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'hash',v_now);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'operation.'||(p_input->'input'->>'action'),p_input->>'id',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION operations_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION operations_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON operation_control_receipts TO service_role;GRANT EXECUTE ON FUNCTION operations_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
