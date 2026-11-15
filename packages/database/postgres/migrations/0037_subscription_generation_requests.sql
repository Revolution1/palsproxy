ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe','subscription_restore','subscription_link','subscription_generation'));
CREATE FUNCTION subscription_generation_request_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;parent subscriptions%ROWTYPE;r JSONB:=p_input->'receipt';result JSONB;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'subscriptions:write',CASE WHEN p_action='generation_request' THEN 'subscriptions' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='generation_request_clean' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='subscription_generation' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='generation_request_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='subscription_generation';RETURN jsonb_build_object('data',result);
 ELSIF p_action<>'generation_request' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO parent FROM subscriptions WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF parent.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR parent.status<>'active' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF r->>'resource_kind' IS DISTINCT FROM 'subscription_generation' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 INSERT INTO subscription_generation_state(subscription_id,due_at,requested_at,requested_revision) VALUES(v_id,0,p_input->>'requested_at',parent.revision) ON CONFLICT(subscription_id) DO UPDATE SET due_at=0,requested_at=excluded.requested_at,requested_revision=excluded.requested_revision,lease_until=CASE WHEN subscription_generation_state.lease_revision=excluded.requested_revision THEN subscription_generation_state.lease_until ELSE 0 END,lease_token=CASE WHEN subscription_generation_state.lease_revision=excluded.requested_revision THEN subscription_generation_state.lease_token ELSE NULL END;
 INSERT INTO subscription_generation_requests(id,subscription_id,configuration_revision,created_at) VALUES(p_input->>'request_id',v_id,parent.revision,p_input->>'requested_at');
 INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_generation',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'request_id',actor.id,'subscription.generation_requested',v_id,p_input->>'requested_at',p_input->>'request_id');
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION subscription_generation_request_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION subscription_generation_request_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION subscription_generation_request_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
