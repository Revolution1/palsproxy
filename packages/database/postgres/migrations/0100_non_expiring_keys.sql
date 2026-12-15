-- Explicit JSON null reserves Number.MAX_SAFE_INTEGER in the NOT NULL expiry column.
CREATE OR REPLACE FUNCTION governance_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;result JSONB;cfg JSONB:=p_input->'input';r JSONB:=p_input->'receipt';
BEGIN
 IF p_action='key_lookup' THEN
  SELECT to_jsonb(t) INTO result FROM(SELECT k.id,k.member_id,k.created_at,m.role FROM api_keys k JOIN members m ON m.id=k.member_id WHERE k.token_hash=p_input->>'hash' AND k.revoked_at IS NULL AND k.expires_at>v_now AND m.status='active') t;
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='key_use' THEN
  UPDATE api_keys SET last_used_at=v_now WHERE token_hash=p_input->>'hash' AND revoked_at IS NULL AND expires_at>v_now AND (last_used_at IS NULL OR last_used_at<v_now) AND EXISTS(SELECT 1 FROM members m WHERE m.id=api_keys.member_id AND m.status='active');
  RETURN jsonb_build_object('data',NULL);
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('site_read','site_update') THEN 'site:manage' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action IN('site_read','site_update') AND actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action IN('key_create','key_receipt') AND NOT EXISTS(SELECT 1 FROM sessions WHERE token_hash=p->>'hash' AND created_at>=v_now-600) THEN RETURN jsonb_build_object('error','reauthentication_required');END IF;
 CASE p_action
 WHEN 'site_read' THEN SELECT to_jsonb(t) INTO result FROM(SELECT site_name,revision,description,help_url,default_language,timezone FROM instance_state WHERE id=1) t;
 WHEN 'site_update' THEN
  UPDATE instance_state SET site_name=cfg->>'site_name',description=COALESCE(cfg->>'description',description),help_url=COALESCE(cfg->>'help_url',help_url),default_language=COALESCE(cfg->>'default_language',default_language),timezone=COALESCE(cfg->>'timezone',timezone),revision=revision+1 WHERE id=1 AND revision=(p_input->>'revision')::INTEGER;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'site.updated','instance',p_input->>'created_at',p_request_id);
 WHEN 'key_policy' THEN SELECT jsonb_build_object('key_days',key_days) INTO result FROM access_policy WHERE id=1;
 WHEN 'keys_list' THEN SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM(SELECT id,name,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=actor.id AND deleted_at IS NULL AND id>COALESCE(p_input->>'cursor','') ORDER BY id LIMIT 51) t;
 WHEN 'key_create' THEN
  -- Member lock serializes key count admission and member role/status changes.
  PERFORM id FROM members WHERE id=actor.id FOR UPDATE;
  PERFORM id FROM access_policy WHERE id=1 FOR SHARE;
  IF NOT FOUND OR cfg->'expires_in_days' IS NULL OR
     (cfg->'expires_in_days' <> 'null'::jsonb AND
      (jsonb_typeof(cfg->'expires_in_days') <> 'number' OR
       (cfg->>'expires_in_days')::INTEGER NOT BETWEEN 1 AND (SELECT key_days FROM access_policy WHERE id=1))) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM api_keys WHERE member_id=actor.id AND revoked_at IS NULL AND expires_at>v_now)>=20 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'api_key' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) VALUES(p_input->>'id',actor.id,cfg->>'name',p_input->>'hash',(p_input->>'created_epoch')::BIGINT,CASE WHEN cfg->'expires_in_days' = 'null'::jsonb THEN 9007199254740991
       ELSE (p_input->>'created_epoch')::BIGINT+(cfg->>'expires_in_days')::INTEGER*86400 END);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','api_key',r->>'resource_id',NULL,r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'api_key.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_delete' THEN
  IF p->>'kind' IS DISTINCT FROM 'session' THEN RETURN jsonb_build_object('error','forbidden');END IF;
  UPDATE api_keys SET deleted_at=v_now WHERE id=p_input->>'id' AND member_id=actor.id AND deleted_at IS NULL AND (revoked_at IS NOT NULL OR expires_at<=v_now);
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE operation_receipts SET response_sealed=NULL WHERE resource_kind='api_key' AND resource_id=p_input->>'id';
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'api_key.deleted',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_revoke' THEN
  UPDATE api_keys SET revoked_at=COALESCE(revoked_at,v_now) WHERE id=p_input->>'id' AND member_id=actor.id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'api_key.revoked',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN k.revoked_at IS NULL AND k.expires_at>v_now THEN 1 ELSE 0 END) INTO result FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='api_key' AND k.member_id=actor.id;
 WHEN 'key_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.resource_kind='api_key' AND k.member_id=actor.id AND o.expires_at<=v_now AND o.response_sealed IS NOT NULL ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.resource_kind='api_key' AND k.member_id=actor.id AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
