CREATE OR REPLACE FUNCTION invitation_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;cfg access_policy%ROWTYPE;r JSONB:=p_input->'receipt';result JSONB;n INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('requests_admit','invitation_policy') THEN 'authenticated' WHEN p_action='invitations_list' THEN 'invitations:read' ELSE 'invitations:write' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO STRICT cfg FROM access_policy WHERE id=1 FOR SHARE;
 CASE p_action
 WHEN 'requests_admit' THEN
  INSERT INTO usage_daily(day,metric,admitted) SELECT floor(extract(epoch FROM clock_timestamp())/86400)::INTEGER,'requests',1 FROM usage_policy WHERE id=1 ON CONFLICT(day,metric) DO UPDATE SET admitted=usage_daily.admitted+1 WHERE usage_daily.admitted<(SELECT daily_requests FROM usage_policy WHERE id=1) RETURNING admitted INTO n;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','usage_budget_exceeded'); END IF;
  result:=to_jsonb(n);
 WHEN 'invitation_policy' THEN result:=to_jsonb(cfg);
 WHEN 'invitations_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM (SELECT i.id,i.email,i.created_by,m.display_name AS creator_name,i.created_at,i.expires_at,i.consumed_at,i.revoked_at FROM invitations i JOIN members m ON m.id=i.created_by WHERE i.id>COALESCE(p_input->>'cursor','') AND (actor.role='owner' OR i.created_by=actor.id)
    AND (COALESCE(p_input->'filters'->>'q','')='' OR strpos(lower(i.email),lower(p_input->'filters'->>'q'))>0)
    AND (p_input->'filters'->>'status' IS NULL OR CASE WHEN i.revoked_at IS NOT NULL THEN 'revoked' WHEN i.consumed_at IS NOT NULL THEN 'consumed' WHEN i.expires_at<=v_now THEN 'expired' ELSE 'active' END=p_input->'filters'->>'status')
    ORDER BY i.id LIMIT 51) t;
 WHEN 'invitation_create' THEN
  IF cfg.revision IS DISTINCT FROM (p_input->>'policy_revision')::INTEGER OR cfg.invitations_enabled<>1 OR (actor.role NOT IN('owner','admin') AND cfg.member_invitations<>1) THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  IF r IS NULL OR (r->>'resource_kind') IS DISTINCT FROM 'invitation' OR (r->>'resource_id') IS DISTINCT FROM (p_input->>'id') OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL OR (p_input->>'expires_at')::BIGINT>v_now+cfg.invitation_days*86400 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  INSERT INTO invitations(id,token_hash,email,created_by,created_at,expires_at) VALUES(p_input->>'id',p_input->>'hash',p_input->>'email',actor.id,v_now,(p_input->>'expires_at')::BIGINT);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','invitation',r->>'resource_id',NULL,r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'invitation.created',p_input->>'id',to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
  result:=NULL;
 WHEN 'invitation_revoke' THEN
  UPDATE invitations SET revoked_at=COALESCE(revoked_at,v_now) WHERE id=p_input->>'id' AND (actor.role='owner' OR created_by=actor.id);
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'invitation.revoked',p_input->>'id',to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 WHEN 'invitation_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN i.id IS NOT NULL AND i.created_by=actor.id AND i.revoked_at IS NULL AND i.consumed_at IS NULL AND i.expires_at>v_now AND cfg.invitations_enabled=1 AND (actor.role IN('owner','admin') OR cfg.member_invitations=1) THEN 1 ELSE 0 END) INTO result FROM operation_receipts o LEFT JOIN invitations i ON i.id=o.resource_id
  WHERE o.resource_kind='invitation' AND ((p_input->>'receipt_id' IS NOT NULL AND o.id=p_input->>'receipt_id') OR (p_input->>'invitation_id' IS NOT NULL AND i.id=p_input->>'invitation_id' AND i.created_by=actor.id)) ORDER BY o.created_at DESC LIMIT 1;
 WHEN 'invitation_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE expires_at<=v_now AND (response_sealed IS NOT NULL OR response_json IS NOT NULL) ORDER BY expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE created_at<v_now-604800 ORDER BY created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
