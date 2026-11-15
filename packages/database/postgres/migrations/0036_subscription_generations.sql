CREATE TABLE subscription_generation_state(subscription_id TEXT PRIMARY KEY REFERENCES subscriptions(id) ON DELETE CASCADE,due_at BIGINT NOT NULL DEFAULT 0,lease_token TEXT,lease_revision INTEGER,lease_until BIGINT NOT NULL DEFAULT 0,checked_revision INTEGER,checked_at TEXT,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','succeeded','failed')),error_code TEXT,node_count INTEGER,fingerprint TEXT,output_ciphertext TEXT,last_success_at TEXT,requested_at TEXT,requested_revision INTEGER);
CREATE INDEX subscription_generation_due ON subscription_generation_state(due_at,lease_until);
CREATE TABLE subscription_generations(sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,configuration_revision INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN('succeeded','failed')),node_count INTEGER,node_changes TEXT,error_code TEXT,created_at TEXT NOT NULL,task_id TEXT UNIQUE);
CREATE INDEX subscription_generations_history ON subscription_generations(subscription_id,sequence DESC);
CREATE TABLE subscription_generation_requests(id TEXT PRIMARY KEY,subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,configuration_revision INTEGER NOT NULL,created_at TEXT NOT NULL,generation_sequence BIGINT REFERENCES subscription_generations(sequence) ON DELETE SET NULL);
CREATE INDEX subscription_generation_request_pending ON subscription_generation_requests(subscription_id,configuration_revision) WHERE generation_sequence IS NULL;
CREATE OR REPLACE FUNCTION stored_content_bytes_v1() RETURNS BIGINT LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT (SELECT COALESCE(sum(octet_length(sealed_nodes)),0) FROM source_snapshots)+COALESCE((SELECT sum(octet_length(sealed_url)+COALESCE(octet_length(sealed_headers),0)) FROM source_remote),0)+(SELECT COALESCE(sum(octet_length(spec_ciphertext)+COALESCE(octet_length(output_ciphertext),0)),0) FROM subscription_history)+(SELECT COALESCE(sum(octet_length(content_ciphertext)),0) FROM recipe_versions)+(SELECT COALESCE(sum(octet_length(output_ciphertext)),0) FROM subscription_generation_state);
$fn$;
CREATE FUNCTION generation_actor_v1(p JSONB) RETURNS SETOF members LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT m.* FROM members m JOIN subscriptions s ON s.owner_id=m.id JOIN subscription_generation_state g ON g.subscription_id=s.id WHERE p->>'kind'='subscription_generation' AND m.id=p->>'id' AND m.status='active' AND s.id=p->>'subscription_id' AND s.revision=(p->>'subscription_revision')::INTEGER AND s.status='active' AND g.lease_token=p->>'lease_token' AND g.lease_revision=s.revision AND g.lease_until>extract(epoch FROM clock_timestamp()) FOR SHARE OF m,s,g;
$fn$;
CREATE FUNCTION subscription_generation_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;cfg usage_policy%ROWTYPE;old subscription_generation_state%ROWTYPE;candidate RECORD;item JSONB;v_result JSONB:=p_input->'result';checks JSONB:=p_input->'checks';result JSONB:='[]';v_token TEXT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_day INTEGER:=floor(extract(epoch FROM clock_timestamp())/86400);v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_limit INTEGER;v_insert BOOLEAN;
BEGIN
 IF p_action='generation_read' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'subscriptions:read','subscriptions',p_input->>'id');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=p_input->>'id' AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.sequence DESC),'[]'::JSONB) INTO result FROM(SELECT sequence,configuration_revision,status,node_count,node_changes,error_code,created_at FROM subscription_generations WHERE subscription_id=p_input->>'id' AND sequence<COALESCE(NULLIF(p_input->>'cursor','')::BIGINT,9007199254740991) ORDER BY sequence DESC LIMIT 51)t;
  RETURN jsonb_build_object('data',jsonb_build_object('items',result,'state',(SELECT jsonb_build_object('status',status,'checked_revision',checked_revision,'checked_at',checked_at,'last_success_at',last_success_at,'lease_until',lease_until,'lease_revision',lease_revision,'requested_at',requested_at,'requested_revision',requested_revision) FROM subscription_generation_state WHERE subscription_id=p_input->>'id')));
 END IF;
 IF p_action='generation_initialize' THEN
  INSERT INTO subscription_generation_state(subscription_id) SELECT s.id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.status='active' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM subscription_generation_state g WHERE g.subscription_id=s.id) ORDER BY s.id LIMIT 100 ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='generation_claim' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 5 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
  FOR candidate IN SELECT s.id,s.owner_id,s.revision,m.role FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id WHERE g.due_at<=v_now AND g.lease_until<=v_now AND s.status='active' AND m.status='active' AND (p_input->>'requested_id' IS NULL OR (s.id=p_input->>'requested_id' AND g.requested_at IS NOT NULL AND g.requested_revision=s.revision)) ORDER BY g.due_at,s.id LIMIT v_limit FOR UPDATE OF g LOOP
   IF (SELECT count(*) FROM subscription_generation_state WHERE lease_until>v_now)>=cfg.concurrent_builds OR COALESCE((SELECT admitted FROM usage_daily WHERE day=v_day AND metric='builds'),0)>=cfg.daily_builds THEN EXIT;END IF;
   v_token:=gen_random_uuid()::TEXT;
   UPDATE subscription_generation_state SET lease_token=v_token,lease_revision=candidate.revision,lease_until=v_now+120 WHERE subscription_id=candidate.id;
   INSERT INTO usage_daily(day,metric,admitted) VALUES(v_day,'builds',1) ON CONFLICT(day,metric) DO UPDATE SET admitted=usage_daily.admitted+1;
   result:=result||jsonb_build_array(jsonb_build_object('kind','subscription_generation','id',candidate.owner_id,'role',candidate.role,'subscription_id',candidate.id,'subscription_revision',candidate.revision,'lease_token',v_token));
  END LOOP;RETURN jsonb_build_object('data',result);
 ELSIF p_action='generation_discard' THEN
  UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);
 END IF;
 IF p_action='generation_finish' THEN SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;END IF;
 SELECT * INTO actor FROM generation_actor_v1(p);
 IF NOT FOUND THEN
  IF p_action='generation_finish' THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  RETURN jsonb_build_object('error','revision_conflict');
 END IF;
 IF p_action='generation_snapshot' THEN SELECT to_jsonb(s) INTO result FROM subscriptions s WHERE id=p->>'subscription_id';RETURN jsonb_build_object('data',result);END IF;
 SELECT * INTO old FROM subscription_generation_state WHERE subscription_id=p->>'subscription_id' FOR UPDATE;
 IF p_action='generation_current' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
 IF p_action<>'generation_finish' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_result->>'status'='succeeded' THEN
  IF checks IS NULL OR jsonb_array_length(checks->'managed')>0 THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id) FOR SHARE) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=p->>'subscription_id' AND ((s.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.template_recipe_id AND r.owner_id=s.owner_id AND v.version=s.template_version)) OR (s.script_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.script_recipe_id AND r.owner_id=s.owner_id AND v.version=s.script_version)))) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
 END IF;
 v_insert:=old.requested_at IS NOT NULL OR old.checked_revision IS NULL OR old.status<>v_result->>'status' OR COALESCE(old.error_code,'')<>COALESCE(v_result->>'error_code','') OR (v_result->>'status'='succeeded' AND COALESCE(old.fingerprint,'')<>COALESCE(v_result->>'fingerprint',''));
 IF v_insert THEN
  INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,node_changes,error_code,created_at,task_id) VALUES(p->>'subscription_id',(p->>'subscription_revision')::INTEGER,v_result->>'status',(v_result->>'node_count')::INTEGER,NULLIF(v_result->'node_changes','null'::JSONB)::TEXT,v_result->>'error_code',v_time,p->>'lease_token');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,task_id,resource_revision) VALUES(p->>'lease_token',actor.id,CASE WHEN old.requested_at IS NOT NULL THEN 'subscription.generation_' ELSE 'subscription.automatic_generation_' END||(v_result->>'status'),p->>'subscription_id',v_time,v_result->>'error_code',p->>'lease_token',(p->>'subscription_revision')::INTEGER);
  UPDATE subscription_generation_requests SET generation_sequence=(SELECT sequence FROM subscription_generations WHERE task_id=p->>'lease_token') WHERE subscription_id=p->>'subscription_id' AND configuration_revision=(p->>'subscription_revision')::INTEGER AND generation_sequence IS NULL;
 END IF;
 UPDATE subscription_generation_state SET checked_revision=(p->>'subscription_revision')::INTEGER,checked_at=v_time,status=v_result->>'status',error_code=v_result->>'error_code',node_count=(v_result->>'node_count')::INTEGER,fingerprint=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'fingerprint' ELSE fingerprint END,output_ciphertext=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'output_ciphertext' ELSE output_ciphertext END,last_success_at=CASE WHEN v_result->>'status'='succeeded' THEN v_time ELSE last_success_at END,due_at=CASE WHEN v_result->>'error_code'='usage_budget_exceeded' THEN (v_day+1)*86400 ELSE v_now+300 END,lease_token=NULL,lease_revision=NULL,lease_until=0,requested_at=NULL,requested_revision=NULL WHERE subscription_id=p->>'subscription_id';
 IF v_result->>'status'='succeeded' AND COALESCE(octet_length(v_result->>'output_ciphertext'),0)>COALESCE(octet_length(old.output_ciphertext),0) AND stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 RETURN jsonb_build_object('data',TRUE);
EXCEPTION WHEN raise_exception THEN IF SQLERRM='usage_content_limit' THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;
REVOKE ALL ON FUNCTION generation_actor_v1(JSONB),subscription_generation_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION generation_actor_v1(JSONB),subscription_generation_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON subscription_generation_state,subscription_generations,subscription_generation_requests TO service_role;GRANT USAGE,SELECT ON SEQUENCE subscription_generations_sequence_seq TO service_role;GRANT EXECUTE ON FUNCTION generation_actor_v1(JSONB),subscription_generation_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;
