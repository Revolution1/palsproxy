CREATE FUNCTION session_actor_v1(p_principal JSONB,p_now BIGINT) RETURNS SETOF members LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $actor$
 SELECT m.* FROM members m JOIN sessions s ON s.member_id=m.id JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=m.id
 WHERE p_principal->>'kind'='session' AND m.id=p_principal->>'id' AND m.role=p_principal->>'role' AND m.status='active' AND s.token_hash=p_principal->>'hash' AND s.revoked_at IS NULL AND s.expires_at>p_now
 AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch)) FOR SHARE OF m,s,a;

$actor$;
REVOKE ALL ON FUNCTION session_actor_v1(JSONB,BIGINT) FROM PUBLIC;
CREATE OR REPLACE FUNCTION security_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal'; v_now BIGINT:=(p_input->>'now')::BIGINT; actor members%ROWTYPE; current_session sessions%ROWTYPE; result JSONB; prior INTEGER; n INTEGER; cfg JSONB:=p_input->'input';
BEGIN
 IF p->>'kind' IS DISTINCT FROM 'session' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM session_actor_v1(p,v_now);
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action LIKE 'access_%' THEN 'forbidden' ELSE 'authentication_required' END); END IF;
 SELECT * INTO STRICT current_session FROM sessions WHERE token_hash=p->>'hash';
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
  IF current_session.created_at<v_now-600 THEN RETURN jsonb_build_object('error','reauthentication_required'); END IF;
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
  IF current_session.created_at<v_now-600 THEN RETURN jsonb_build_object('error','reauthentication_required'); END IF;
  IF jsonb_typeof(cfg)<>'object' OR (cfg->>'invitation_days')::INTEGER NOT BETWEEN 1 AND 30 OR (cfg->>'member_limit')::INTEGER NOT BETWEEN 1 AND 1000 OR (cfg->>'session_days')::INTEGER NOT BETWEEN 1 AND 90 OR (cfg->>'key_days')::INTEGER NOT BETWEEN 1 AND 365 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE access_policy SET invitations_enabled=(cfg->>'invitations_enabled')::BOOLEAN::INTEGER,invitation_days=(cfg->>'invitation_days')::INTEGER,member_limit=(cfg->>'member_limit')::INTEGER,session_days=(cfg->>'session_days')::INTEGER,key_days=(cfg->>'key_days')::INTEGER,member_invitations=(cfg->>'member_invitations')::BOOLEAN::INTEGER,password_allowed=(cfg->>'password_allowed')::BOOLEAN::INTEGER,github_allowed=(cfg->>'github_allowed')::BOOLEAN::INTEGER,revision=revision+1
  WHERE id=1 AND revision=(p_input->>'revision')::INTEGER AND EXISTS(SELECT 1 FROM auth_policy a WHERE a.id=1 AND a.revision=(p_input->>'environment_revision')::INTEGER AND ((a.environment_password=1 AND (cfg->>'password_allowed')::BOOLEAN AND EXISTS(SELECT 1 FROM members m JOIN password_credentials c ON c.member_id=m.id WHERE m.role='owner' AND m.status='active')) OR (a.environment_github=1 AND (cfg->>'github_allowed')::BOOLEAN AND (p_input->>'github_ready')::BOOLEAN AND EXISTS(SELECT 1 FROM members m JOIN member_identities i ON i.member_id=m.id WHERE m.role='owner' AND m.status='active' AND i.provider='github')))) AND ((current_session.method='password' AND (cfg->>'password_allowed')::BOOLEAN) OR (current_session.method='github' AND (cfg->>'github_allowed')::BOOLEAN));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  UPDATE auth_policy SET password_epoch=password_epoch+CASE WHEN password_enabled<>environment_password*(SELECT password_allowed FROM access_policy WHERE id=1) THEN 1 ELSE 0 END,github_epoch=github_epoch+CASE WHEN github_enabled<>environment_github*(SELECT github_allowed FROM access_policy WHERE id=1) THEN 1 ELSE 0 END,password_enabled=environment_password*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=environment_github*(SELECT github_allowed FROM access_policy WHERE id=1) WHERE id=1;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'site.access_updated','instance',to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
  result:=NULL;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
CREATE TABLE usage_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 sources_per_member INTEGER NOT NULL DEFAULT 20 CHECK(sources_per_member BETWEEN 1 AND 10000),
 subscriptions_per_member INTEGER NOT NULL DEFAULT 10 CHECK(subscriptions_per_member BETWEEN 1 AND 10000),
 refresh_minutes INTEGER NOT NULL DEFAULT 60 CHECK(refresh_minutes BETWEEN 5 AND 1440),
 concurrent_builds INTEGER NOT NULL DEFAULT 2 CHECK(concurrent_builds BETWEEN 1 AND 20),
 daily_builds INTEGER NOT NULL DEFAULT 200 CHECK(daily_builds BETWEEN 1 AND 1000000),
 daily_fetches INTEGER NOT NULL DEFAULT 1000 CHECK(daily_fetches BETWEEN 1 AND 1000000),
 daily_scripts INTEGER NOT NULL DEFAULT 5000 CHECK(daily_scripts BETWEEN 1 AND 1000000),
 daily_requests INTEGER NOT NULL DEFAULT 100000 CHECK(daily_requests BETWEEN 1 AND 100000000),
 content_bytes BIGINT NOT NULL DEFAULT 104857600 CHECK(content_bytes BETWEEN 1048576 AND 10737418240)
) USING heap;
INSERT INTO usage_policy(id) VALUES(1);
CREATE TABLE usage_daily (
 day INTEGER NOT NULL CHECK(day>=0),
 metric TEXT NOT NULL CHECK(metric IN ('builds','fetches','scripts','requests')),
 admitted INTEGER NOT NULL DEFAULT 0 CHECK(admitted>=0),
 PRIMARY KEY(day,metric)
) USING heap;

CREATE TABLE operation_receipts(id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,resource_kind TEXT NOT NULL CHECK(resource_kind='invitation'),resource_id TEXT NOT NULL,response_json TEXT,response_sealed TEXT,created_at BIGINT NOT NULL,expires_at BIGINT NOT NULL) USING heap;
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
CREATE FUNCTION invitation_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;cfg access_policy%ROWTYPE;r JSONB:=p_input->'receipt';result JSONB;n INTEGER;
BEGIN
 SELECT * INTO actor FROM session_actor_v1(p,v_now);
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
REVOKE ALL ON FUNCTION invitation_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE target TEXT;
BEGIN
 FOREACH target IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=target) THEN
  EXECUTE format('REVOKE ALL ON FUNCTION session_actor_v1(JSONB,BIGINT) FROM %I',target);
  EXECUTE format('REVOKE ALL ON FUNCTION invitation_v1(TEXT,JSONB,TEXT) FROM %I',target);
 END IF; END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT EXECUTE ON FUNCTION session_actor_v1(JSONB,BIGINT),invitation_v1(TEXT,JSONB,TEXT) TO service_role;
  GRANT SELECT,INSERT,UPDATE,DELETE ON operation_receipts,usage_policy,usage_daily TO service_role;
 END IF;
END $grant$;
