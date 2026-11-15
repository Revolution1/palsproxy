ALTER TABLE sessions ADD COLUMN public_id TEXT NOT NULL DEFAULT replace(gen_random_uuid()::TEXT,'-','');
CREATE UNIQUE INDEX sessions_public_id ON sessions(public_id);
CREATE INDEX sessions_member_order ON sessions(member_id,created_at DESC,public_id DESC);
CREATE TABLE session_revocations(id TEXT PRIMARY KEY,session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,revoked_count INTEGER NOT NULL CHECK(revoked_count>=0),created_at BIGINT NOT NULL) USING heap;
CREATE INDEX session_revocations_session ON session_revocations(session_hash);
CREATE FUNCTION security_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal'; v_now BIGINT:=(p_input->>'now')::BIGINT; actor members%ROWTYPE; current_session sessions%ROWTYPE; result JSONB; prior INTEGER; n INTEGER; cfg JSONB:=p_input->'input';
BEGIN
 IF p->>'kind' IS DISTINCT FROM 'session' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT m.* INTO actor FROM members m JOIN sessions s ON s.member_id=m.id JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=m.id
 WHERE m.id=p->>'id' AND m.role=p->>'role' AND m.status='active' AND s.token_hash=p->>'hash' AND s.revoked_at IS NULL AND s.expires_at>v_now
 AND ((s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version) OR (s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch)) FOR SHARE OF m,s,a;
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
REVOKE ALL ON FUNCTION security_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION security_v1(TEXT,JSONB,TEXT) FROM %I',r); END IF; END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,DELETE ON session_revocations TO service_role; GRANT EXECUTE ON FUNCTION security_v1(TEXT,JSONB,TEXT) TO service_role; END IF;
END $grant$;
