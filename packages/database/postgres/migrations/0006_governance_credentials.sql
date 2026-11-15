-- Current-model business credentials. No fallback to another backend or old protocol.
ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN ('invitation','api_key'));
CREATE FUNCTION business_actor_v1(p JSONB,p_now BIGINT,p_scope TEXT,p_resource TEXT DEFAULT NULL,p_id TEXT DEFAULT NULL) RETURNS SETOF members LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $actor$
DECLARE k api_keys%ROWTYPE;m members%ROWTYPE;
BEGIN
 IF p->>'kind'='session' THEN RETURN QUERY SELECT * FROM session_actor_v1(p,p_now);RETURN;END IF;
 IF p->>'kind' IS DISTINCT FROM 'key' OR p_scope IS NULL THEN RETURN;END IF;
 SELECT * INTO m FROM members WHERE id=p->>'id' AND role=p->>'role' AND status='active' FOR SHARE;
 IF NOT FOUND THEN RETURN;END IF;
 SELECT * INTO k FROM api_keys WHERE member_id=m.id AND token_hash=p->>'hash' AND id=p->>'key_id' AND revoked_at IS NULL AND expires_at>p_now FOR SHARE;
 IF NOT FOUND THEN RETURN;END IF;
 IF p_scope<>'authenticated' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(k.scopes::JSONB) v WHERE v=p_scope OR (p_scope LIKE 'invitations:%' AND v='invitations:manage')) THEN RETURN;END IF;
 IF p_resource IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(k.resource_policy::JSONB->p_resource->'existing_ids') v WHERE v=p_id) THEN RETURN;END IF;
 RETURN NEXT m;
END $actor$;
REVOKE ALL ON FUNCTION business_actor_v1(JSONB,BIGINT,TEXT,TEXT,TEXT) FROM PUBLIC;
CREATE OR REPLACE FUNCTION member_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;target members%ROWTYPE;result JSONB;v_id TEXT:=p_input->>'id';v_role TEXT:=p_input->>'role';v_status TEXT:=p_input->>'status';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('managed_members','managed_member','member_access','member_update') THEN 'members:manage' WHEN p_action='member_profile' THEN 'profile:write' WHEN p_action='member_avatar' THEN 'members:read' END,CASE WHEN p_action IN('managed_member','member_access','member_update') THEN 'members' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action IN('managed_members','managed_member','member_access','member_update') AND actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 CASE p_action
 WHEN 'managed_members' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM (
   SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at FROM members m
   WHERE (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k,jsonb_array_elements_text(k.resource_policy::JSONB->'members'->'existing_ids') ids WHERE k.token_hash=p->>'hash' AND ids=m.id)) AND m.id>COALESCE(p_input->>'cursor','') AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'role' IS NULL OR m.role=p_input->>'role') AND (p_input->>'status' IS NULL OR m.status=p_input->>'status')
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id')) ORDER BY m.id LIMIT 51
  ) t;
 WHEN 'managed_member' THEN
  SELECT to_jsonb(t) INTO result FROM (SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at,
   (SELECT count(*) FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id WHERE s.member_id=m.id AND m.status='active' AND s.revoked_at IS NULL AND s.expires_at>v_now AND ((s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch) OR (s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version))) AS active_sessions,
   (SELECT count(*) FROM api_keys k WHERE k.member_id=m.id AND m.status='active' AND k.revoked_at IS NULL AND k.expires_at>v_now) AS active_keys,
   (m.role='owner' AND m.status='active' AND (SELECT count(*) FROM members WHERE role='owner' AND status='active')=1) AS last_active_owner
   FROM members m WHERE m.id=v_id) t;
 WHEN 'member_access' THEN SELECT jsonb_build_object('role',role,'status',status) INTO result FROM members WHERE id=v_id;
 WHEN 'member_update' THEN
  IF v_role NOT IN('owner','admin','member') OR v_status NOT IN('active','suspended') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  SELECT * INTO target FROM members WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF target.status='pending_verification' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  IF actor.role<>'owner' AND (target.role<>'member' OR v_role<>'member') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF target.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR (target.role='owner' AND target.status='active' AND NOT(v_role='owner' AND v_status='active') AND (SELECT count(*) FROM members WHERE role='owner' AND status='active')<=1) THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  UPDATE members SET role=v_role,status=v_status,revision=revision+1 WHERE id=v_id;
  IF v_status='suspended' THEN UPDATE sessions SET revoked_at=v_now WHERE member_id=v_id AND revoked_at IS NULL;UPDATE api_keys SET revoked_at=v_now WHERE member_id=v_id AND revoked_at IS NULL; END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'member.access_updated',v_id,p_input->>'created_at',p_request_id);
 WHEN 'member_profile' THEN
  IF p_input->>'name' IS NULL OR length(btrim(p_input->>'name')) NOT BETWEEN 1 AND 80 OR length(COALESCE(p_input->>'bio',''))>280 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE members SET display_name=p_input->>'name',bio=COALESCE(p_input->>'bio',bio),revision=revision+1 WHERE id=actor.id;
  IF p_input ? 'avatar' THEN
   DELETE FROM member_avatars WHERE member_id=actor.id;
   IF jsonb_typeof(p_input->'avatar')='null' THEN UPDATE members SET avatar_hash=NULL WHERE id=actor.id;
   ELSE
    INSERT INTO member_avatars(member_id,hash,png) VALUES(actor.id,p_input->'avatar'->>'hash',p_input->'avatar'->>'png');
    UPDATE members SET avatar_hash=p_input->'avatar'->>'hash' WHERE id=actor.id;
   END IF;
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'member.profile_updated',actor.id,p_input->>'created_at',p_request_id);
 WHEN 'member_avatar' THEN
  SELECT jsonb_build_object('png',a.png) INTO result FROM member_avatars a JOIN members m ON m.id=a.member_id WHERE m.id=v_id AND m.status='active' AND m.avatar_hash=a.hash AND a.hash=p_input->>'hash';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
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
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM (SELECT i.id,i.email,i.created_by,m.display_name AS creator_name,i.created_at,i.expires_at,i.consumed_at,i.revoked_at FROM invitations i JOIN members m ON m.id=i.created_by WHERE i.id>COALESCE(p_input->>'cursor','') AND (actor.role='owner' OR i.created_by=actor.id) ORDER BY i.id LIMIT 51) t;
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
CREATE OR REPLACE FUNCTION security_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal'; v_now BIGINT:=(p_input->>'now')::BIGINT; actor members%ROWTYPE; current_session sessions%ROWTYPE; result JSONB; prior INTEGER; n INTEGER; cfg JSONB:=p_input->'input';
BEGIN
 IF p->>'kind' NOT IN('session','key') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action LIKE 'access_%' THEN 'site:manage' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action LIKE 'access_%' THEN 'forbidden' ELSE 'authentication_required' END); END IF;
 IF p->>'kind'='session' THEN SELECT * INTO STRICT current_session FROM sessions WHERE token_hash=p->>'hash';END IF;
 CASE p_action
 WHEN 'sessions_list' THEN
  SELECT jsonb_build_object('total',count(*),'others',count(*) FILTER(WHERE s.token_hash<>p->>'hash')) INTO result
  FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id WHERE s.member_id=actor.id AND s.revoked_at IS NULL AND s.expires_at>v_now AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch));
  SELECT jsonb_build_object('totals',result,'observed_at',v_now,'rows',COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB)) INTO result FROM (
   SELECT s.public_id AS id,s.method,s.created_at,s.expires_at,CASE WHEN s.token_hash=p->>'hash' THEN 1 ELSE 0 END AS current FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id
   WHERE s.member_id=actor.id AND s.revoked_at IS NULL AND s.expires_at>v_now AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch))
   AND (p_input->>'cursor_id' IS NULL OR (s.created_at,s.public_id)<((p_input->>'cursor_time')::BIGINT,p_input->>'cursor_id')) ORDER BY s.created_at DESC,s.public_id DESC LIMIT 51
  ) t;
 WHEN 'sessions_revoke_others' THEN
  IF p->>'kind'='session' AND current_session.created_at<v_now-600 THEN RETURN jsonb_build_object('error','reauthentication_required'); END IF;
  -- Serialize receipt creation and protect sessions created after a completed command from replay.
  PERFORM token_hash FROM sessions WHERE token_hash=p->>'hash' FOR UPDATE;
  SELECT revoked_count INTO prior FROM session_revocations WHERE id=p_input->>'id' AND session_hash=p->>'hash';
  IF FOUND THEN result:=jsonb_build_object('revoked_count',prior);
  ELSE
   SELECT count(*)::INTEGER INTO n FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id WHERE s.member_id=actor.id AND s.token_hash<>p->>'hash' AND s.revoked_at IS NULL AND s.expires_at>v_now AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch));
   INSERT INTO session_revocations VALUES(p_input->>'id',p->>'hash',n,v_now);
   UPDATE sessions SET revoked_at=v_now WHERE member_id=actor.id AND token_hash<>p->>'hash' AND revoked_at IS NULL;
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'id',actor.id,'sessions.revoke_others',actor.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
   result:=jsonb_build_object('revoked_count',n);
  END IF;
 WHEN 'access_read' THEN
  IF actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  SELECT to_jsonb(a)||jsonb_build_object('member_count',(SELECT count(*) FROM members)) INTO result FROM access_policy a WHERE id=1;
 WHEN 'access_update' THEN
  IF actor.role<>'owner' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF p->>'kind'='session' AND current_session.created_at<v_now-600 THEN RETURN jsonb_build_object('error','reauthentication_required'); END IF;
  IF jsonb_typeof(cfg)<>'object' OR (cfg->>'invitation_days')::INTEGER NOT BETWEEN 1 AND 30 OR (cfg->>'member_limit')::INTEGER NOT BETWEEN 1 AND 1000 OR (cfg->>'session_days')::INTEGER NOT BETWEEN 1 AND 90 OR (cfg->>'key_days')::INTEGER NOT BETWEEN 1 AND 365 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE access_policy SET invitations_enabled=(cfg->>'invitations_enabled')::BOOLEAN::INTEGER,invitation_days=(cfg->>'invitation_days')::INTEGER,member_limit=(cfg->>'member_limit')::INTEGER,session_days=(cfg->>'session_days')::INTEGER,key_days=(cfg->>'key_days')::INTEGER,member_invitations=(cfg->>'member_invitations')::BOOLEAN::INTEGER,password_allowed=(cfg->>'password_allowed')::BOOLEAN::INTEGER,github_allowed=(cfg->>'github_allowed')::BOOLEAN::INTEGER,revision=revision+1
  WHERE id=1 AND revision=(p_input->>'revision')::INTEGER AND EXISTS(SELECT 1 FROM auth_policy a WHERE a.id=1 AND a.revision=(p_input->>'environment_revision')::INTEGER AND ((a.environment_password=1 AND (cfg->>'password_allowed')::BOOLEAN AND EXISTS(SELECT 1 FROM members m JOIN password_credentials c ON c.member_id=m.id WHERE m.role='owner' AND m.status='active')) OR (a.environment_github=1 AND (cfg->>'github_allowed')::BOOLEAN AND (p_input->>'github_ready')::BOOLEAN AND EXISTS(SELECT 1 FROM members m JOIN member_identities i ON i.member_id=m.id WHERE m.role='owner' AND m.status='active' AND i.provider='github')))) AND (p->>'kind'='key' OR (current_session.method='password' AND (cfg->>'password_allowed')::BOOLEAN) OR (current_session.method='github' AND (cfg->>'github_allowed')::BOOLEAN));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  UPDATE auth_policy SET password_epoch=password_epoch+CASE WHEN password_enabled<>environment_password*(SELECT password_allowed FROM access_policy WHERE id=1) THEN 1 ELSE 0 END,github_epoch=github_epoch+CASE WHEN github_enabled<>environment_github*(SELECT github_allowed FROM access_policy WHERE id=1) THEN 1 ELSE 0 END,password_enabled=environment_password*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=environment_github*(SELECT github_allowed FROM access_policy WHERE id=1) WHERE id=1;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'site.access_updated','instance',to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
  result:=NULL;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
CREATE FUNCTION governance_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;result JSONB;cfg JSONB:=p_input->'input';r JSONB:=p_input->'receipt';
BEGIN
 IF p_action='key_lookup' THEN
  SELECT to_jsonb(t) INTO result FROM(SELECT k.id,k.member_id,k.scopes,k.resource_policy,k.created_at,m.role FROM api_keys k JOIN members m ON m.id=k.member_id WHERE k.token_hash=p_input->>'hash' AND k.revoked_at IS NULL AND k.expires_at>v_now AND m.status='active') t;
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
  INSERT INTO audit_events VALUES(p_input->>'audit_id',actor.id,'site.updated','instance',p_input->>'created_at',p_request_id);
 WHEN 'key_policy' THEN SELECT jsonb_build_object('key_days',key_days) INTO result FROM access_policy WHERE id=1;
 WHEN 'keys_list' THEN SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM(SELECT id,name,scopes,resource_policy,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=actor.id AND id>COALESCE(p_input->>'cursor','') ORDER BY id LIMIT 51) t;
 WHEN 'key_create' THEN
  -- Member lock serializes key count admission and member role/status changes.
  PERFORM id FROM members WHERE id=actor.id FOR UPDATE;
  PERFORM id FROM access_policy WHERE id=1 FOR SHARE;
  IF actor.role='member' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(cfg->'scopes') v WHERE v LIKE '%:manage') THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF (cfg->>'expires_in_days')::INTEGER NOT BETWEEN 1 AND (SELECT key_days FROM access_policy WHERE id=1) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM api_keys WHERE member_id=actor.id AND revoked_at IS NULL AND expires_at>v_now)>=20 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'api_key' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO api_keys(id,member_id,name,token_hash,scopes,resource_policy,created_at,expires_at) VALUES(p_input->>'id',actor.id,cfg->>'name',p_input->>'hash',(cfg->'scopes')::TEXT,(cfg->'resource_policy')::TEXT,(p_input->>'created_epoch')::BIGINT,(p_input->>'created_epoch')::BIGINT+(cfg->>'expires_in_days')::INTEGER*86400);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','api_key',r->>'resource_id',NULL,r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events VALUES(p_input->>'audit_id',actor.id,'api_key.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_revoke' THEN
  UPDATE api_keys SET revoked_at=COALESCE(revoked_at,v_now) WHERE id=p_input->>'id' AND member_id=actor.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events VALUES(p_input->>'audit_id',actor.id,'api_key.revoked',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN k.revoked_at IS NULL AND k.expires_at>v_now THEN 1 ELSE 0 END) INTO result FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='api_key' AND k.member_id=actor.id;
 WHEN 'key_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.resource_kind='api_key' AND k.member_id=actor.id AND o.expires_at<=v_now AND o.response_sealed IS NOT NULL ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o JOIN api_keys k ON k.id=o.resource_id WHERE o.resource_kind='api_key' AND k.member_id=actor.id AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION governance_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
  EXECUTE format('REVOKE ALL ON FUNCTION business_actor_v1(JSONB,BIGINT,TEXT,TEXT,TEXT) FROM %I',r);
  EXECUTE format('REVOKE ALL ON FUNCTION governance_v1(TEXT,JSONB,TEXT) FROM %I',r);
 END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION business_actor_v1(JSONB,BIGINT,TEXT,TEXT,TEXT),governance_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $grant$;
