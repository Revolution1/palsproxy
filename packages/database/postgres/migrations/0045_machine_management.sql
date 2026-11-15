-- Current model: machine mutations and their atomic receipts.
ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe','subscription_restore','subscription_link','subscription_generation','machine','machine_enrollment'));
CREATE FUNCTION machine_management_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE;p JSONB:=p_input->'principal';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';v_revision INTEGER:=(p_input->>'revision')::INTEGER;v_action TEXT;v_kind TEXT;v_resource TEXT;result JSONB;v_scope TEXT;
BEGIN
 IF p_action NOT IN('machine_receipt','machine_clean_receipts','machine_create','machine_issue_enrollment','machine_rename','machine_record','machine_revoke') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action IN('machine_receipt','machine_clean_receipts') THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='machine_clean_receipts' THEN
   IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('machine','machine_enrollment') AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at,id LIMIT (p_input->>'limit')::INTEGER);
   DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('machine','machine_enrollment') AND created_at<v_now-604800 ORDER BY created_at,id LIMIT (p_input->>'limit')::INTEGER);
  ELSE
   SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN (r.resource_kind='machine' AND m.revision=1 AND m.enrollment_state='pending' OR r.resource_kind='machine_enrollment' AND m.enrollment_state='pending' AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>v_now) AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.scopes::JSONB ? CASE WHEN r.resource_kind='machine' THEN 'machines:write' ELSE 'machines:enroll' END AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts r LEFT JOIN machine_enrollments e ON r.resource_kind='machine_enrollment' AND e.id=r.resource_id JOIN machines m ON m.id=CASE WHEN r.resource_kind='machine' THEN r.resource_id ELSE e.machine_id END AND m.owner_id=actor.id WHERE r.id=v_id AND r.resource_kind IN('machine','machine_enrollment');
  END IF;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('machine_revoke','machine_issue_enrollment') THEN 'machines:enroll' ELSE 'machines:write' END,CASE WHEN p_action<>'machine_create' THEN 'machines' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='machine_create' THEN
  IF p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys WHERE id=p->>'key_id' AND resource_policy::JSONB->'machines'->>'allow_create'='true') THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_input->>'name' IS NULL OR length(p_input->>'name') NOT BETWEEN 1 AND 80 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  v_kind:='machine';v_resource:=v_id;
  INSERT INTO machines(id,owner_id,name,created_at) VALUES(v_id,actor.id,p_input->>'name',p_input->>'created_at');
  v_action:='machine.created';
 ELSE
  IF p_action='machine_issue_enrollment' THEN PERFORM pg_advisory_xact_lock(hashtextextended(current_schema()||':agent-capacity',0));END IF;
 IF v_revision IS NULL OR v_revision<1 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 PERFORM 1 FROM machines WHERE id=v_id AND owner_id=actor.id AND revision=v_revision FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='machine_issue_enrollment' THEN
  IF p_input->>'token_hash' IS NULL OR p_input->>'token_hash'!~'^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF NOT EXISTS(SELECT 1 FROM machines WHERE id=v_id AND enrollment_state='pending') OR (p_input->>'capacity' IS NOT NULL AND machine_slots_v1(v_id,v_now)>=(p_input->>'capacity')::BIGINT) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE machine_enrollments SET revoked_at=v_now WHERE machine_id=v_id AND consumed_at IS NULL AND revoked_at IS NULL;
  v_kind:='machine_enrollment';v_resource:=p_input->>'enrollment_id';
  INSERT INTO machine_enrollments(id,machine_id,token_hash,created_at,expires_at) VALUES(v_resource,v_id,p_input->>'token_hash',(p_input->>'now')::BIGINT,(p_input->>'now')::BIGINT+600);
  UPDATE machines SET revision=revision+1 WHERE id=v_id;
  v_action:='machine.enrollment_issued';
 ELSIF p_action='machine_rename' THEN
  IF p_input->>'name' IS NULL OR length(p_input->>'name') NOT BETWEEN 1 AND 80 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE machines SET name=p_input->>'name',revision=revision+1 WHERE id=v_id;
  v_action:='machine.updated';
 ELSIF p_action='machine_record' THEN
  IF jsonb_typeof(p_input->'record') IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE machines SET record=p_input->'record',revision=revision+1 WHERE id=v_id;
  v_action:='machine.record_updated';
 ELSE
  UPDATE machine_credentials SET revoked_at=v_now WHERE machine_id=v_id AND revoked_at IS NULL;
  UPDATE machine_enrollments SET revoked_at=v_now WHERE machine_id=v_id AND revoked_at IS NULL;
  UPDATE machines SET enrollment_state='revoked',revision=revision+1 WHERE id=v_id;
  v_action:='machine.revoked';
 END IF;
 END IF;
 IF v_kind IS NOT NULL AND p_input->'receipt' IS NOT NULL AND p_input->'receipt'<>'null'::JSONB THEN
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM v_kind OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_resource THEN RAISE EXCEPTION 'Invalid machine receipt' USING ERRCODE='23514';END IF;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash',v_kind,v_resource,p_input->'receipt'->>'response_json',p_input->'receipt'->>'response_sealed',(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,v_action,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION machine_management_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_management_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_management_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
