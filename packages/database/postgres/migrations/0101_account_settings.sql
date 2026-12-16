-- Coarse client labels only. Never store raw user agents or IPs.
ALTER TABLE sessions ADD COLUMN device TEXT CHECK(length(device)<=64);
ALTER TABLE sessions ADD COLUMN last_active_at BIGINT;

CREATE OR REPLACE FUNCTION identity_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable'
SET statement_timeout TO '8s'
AS $fn$
DECLARE result JSONB; member_row members%ROWTYPE; policy_row auth_policy%ROWTYPE; n INTEGER;
 v_now BIGINT:=(p_input->>'now')::BIGINT; v_id TEXT:=p_input->>'id';
 v_epoch INTEGER:=(p_input->>'epoch')::INTEGER; v_hash TEXT:=p_input->>'hash';
 v_revision INTEGER:=(p_input->>'revision')::INTEGER;
 v_password INTEGER:=(p_input->>'password')::INTEGER; v_github INTEGER:=(p_input->>'github')::INTEGER;
BEGIN
 IF jsonb_typeof(p_input)<>'object' OR octet_length(p_input::TEXT)>65536 THEN RAISE EXCEPTION 'invalid_input' USING ERRCODE='22023'; END IF;
 CASE p_action
 WHEN 'instance_read' THEN
  IF NOT EXISTS(SELECT 1 FROM schema_meta WHERE version=1) THEN RAISE EXCEPTION 'storage_unavailable'; END IF;
  SELECT to_jsonb(s) INTO result FROM (SELECT site_name,setup_key,setup_request_hash,description,help_url,default_language,timezone FROM instance_state WHERE id=1) s;
 WHEN 'instance_initialize' THEN
  INSERT INTO instance_state(id,site_name,setup_key,setup_request_hash,initialized_at) VALUES(1,p_input->>'siteName',p_input->>'key',v_hash,p_input->>'created_at');
  INSERT INTO members(id,normalized_email,display_name,role,status,created_at) VALUES(v_id,p_input->>'ownerEmail',p_input->>'ownerName','owner','pending_verification',p_input->>'created_at');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',v_id,'instance.initialize','instance',p_input->>'created_at',p_request_id);
 WHEN 'policy' THEN
  PERFORM id FROM access_policy WHERE id=1 FOR UPDATE;
  INSERT INTO auth_policy(id,revision,password_enabled,github_enabled,environment_password,environment_github) SELECT 1,v_revision,v_password*password_allowed,v_github*github_allowed,v_password,v_github FROM access_policy WHERE id=1 ON CONFLICT(id) DO NOTHING;
  UPDATE auth_policy SET password_epoch=password_epoch+CASE WHEN revision<v_revision THEN 1 ELSE 0 END,github_epoch=github_epoch+CASE WHEN environment_github<>v_github THEN 1 ELSE 0 END,password_enabled=v_password*(SELECT password_allowed FROM access_policy WHERE id=1),github_enabled=v_github*(SELECT github_allowed FROM access_policy WHERE id=1),environment_password=v_password,environment_github=v_github,revision=v_revision WHERE id=1 AND revision<v_revision;
  SELECT * INTO policy_row FROM auth_policy WHERE id=1;
  IF policy_row.id IS NULL OR policy_row.revision<>v_revision OR policy_row.environment_password<>v_password OR policy_row.environment_github<>v_github THEN RAISE EXCEPTION 'auth_config_stale'; END IF;
  SELECT to_jsonb(policy_row)||jsonb_build_object('session_days',session_days) INTO result FROM access_policy WHERE id=1;
 WHEN 'invitation_preview' THEN
  SELECT jsonb_build_object('site_name',COALESCE((SELECT site_name FROM instance_state WHERE id=1),'PalsProxy'),'invitation',(SELECT to_jsonb(s) FROM (SELECT i.expires_at,i.consumed_at,i.revoked_at FROM invitations i JOIN members m ON m.id=i.created_by WHERE i.token_hash=v_hash AND m.status='active' AND (m.role IN('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1) AND (SELECT invitations_enabled FROM access_policy WHERE id=1)=1) s)) INTO result;
 WHEN 'owner' THEN
  SELECT to_jsonb(m) INTO result FROM members m WHERE role='owner' AND status='pending_verification' LIMIT 1;
 WHEN 'password' THEN
  SELECT to_jsonb(s) INTO result FROM (SELECT m.*,p.password_hash,p.version FROM members m JOIN password_credentials p ON p.member_id=m.id WHERE normalized_email=p_input->>'email') s;
 WHEN 'limit' THEN
  INSERT INTO auth_rate_limits(key_hash,window_start,attempts) VALUES(v_hash,v_now,1) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN auth_rate_limits.window_start<=v_now-(p_input->>'window')::BIGINT THEN 1 ELSE auth_rate_limits.attempts+1 END,window_start=CASE WHEN auth_rate_limits.window_start<=v_now-(p_input->>'window')::BIGINT THEN EXCLUDED.window_start ELSE auth_rate_limits.window_start END RETURNING attempts INTO n;
  result:=to_jsonb(n);
 WHEN 'cleanup' THEN
  DELETE FROM auth_rate_limits WHERE key_hash IN(SELECT key_hash FROM auth_rate_limits WHERE window_start<v_now-86400 ORDER BY window_start LIMIT 64);
  DELETE FROM oauth_transactions WHERE state_hash IN(SELECT state_hash FROM oauth_transactions WHERE expires_at<v_now ORDER BY expires_at LIMIT 64);
  DELETE FROM sessions WHERE token_hash IN(SELECT token_hash FROM sessions WHERE expires_at<v_now ORDER BY expires_at LIMIT 64);
 WHEN 'session' THEN
  SELECT to_jsonb(s) INTO result FROM (SELECT m.*,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id ~ '^[1-9][0-9]{0,15}$') AS avatar_url,s.method,s.policy_epoch,s.credential_version,s.created_at,s.expires_at,p.version AS current_version FROM sessions s JOIN members m ON m.id=s.member_id LEFT JOIN password_credentials p ON p.member_id=m.id WHERE s.token_hash=v_hash AND s.revoked_at IS NULL AND s.expires_at>v_now) s;
  IF result IS NOT NULL THEN
   UPDATE sessions SET last_active_at=v_now WHERE token_hash=v_hash AND revoked_at IS NULL AND COALESCE(last_active_at,created_at)<=v_now-900;
  END IF;
 WHEN 'revoke' THEN
  UPDATE sessions SET revoked_at=v_now WHERE token_hash=v_hash AND revoked_at IS NULL;
 WHEN 'issue' THEN
  INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at,device,last_active_at)
  SELECT v_hash,id,p_input->>'method',v_epoch,(p_input->>'version')::INTEGER,v_now,v_now+(p_input->>'days')::INTEGER*86400,p_input->>'device',v_now FROM members WHERE id=v_id AND status='active'
  AND EXISTS(SELECT 1 FROM auth_policy WHERE (CASE WHEN p_input->>'method'='password' THEN password_enabled ELSE github_enabled END)=1 AND (CASE WHEN p_input->>'method'='password' THEN password_epoch ELSE github_epoch END)=v_epoch)
  AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND session_days=(p_input->>'days')::INTEGER)
  AND (p_input->>'method'='github' OR EXISTS(SELECT 1 FROM password_credentials WHERE member_id=members.id AND version=(p_input->>'version')::INTEGER));
  IF NOT FOUND THEN RAISE EXCEPTION 'authentication_required'; END IF;
 WHEN 'bootstrap' THEN
  BEGIN
   UPDATE members SET status='active',revision=revision+1 WHERE id=v_id AND status='pending_verification' AND role='owner' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=v_epoch);
   IF NOT FOUND THEN RAISE EXCEPTION 'owner_already_bound'; END IF;
   INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES(v_id,v_hash,v_now);
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'owner_already_bound'; END;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',v_id,'auth.owner_bound','instance',p_input->>'created_at',p_request_id);
 WHEN 'set_password' THEN
  UPDATE members SET revision=revision+1 WHERE id=v_id AND status='active' AND EXISTS(SELECT 1 FROM auth_policy WHERE password_enabled=1 AND password_epoch=v_epoch);
  IF NOT FOUND THEN RAISE EXCEPTION 'database_transition_conflict'; END IF;
  INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES(v_id,v_hash,v_now) ON CONFLICT(member_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,version=password_credentials.version+1,changed_at=EXCLUDED.changed_at;
  UPDATE sessions SET revoked_at=v_now WHERE member_id=v_id AND method='password';
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',v_id,'auth.password_changed',v_id,p_input->>'created_at',p_request_id);
 WHEN 'put_oauth' THEN
  INSERT INTO oauth_transactions(state_hash,verifier_hash,invitation_hash,bootstrap_member_id,policy_epoch,expires_at) VALUES(p_input->>'state_hash',p_input->>'verifier_hash',p_input->>'invitation_hash',p_input->>'bootstrap_member_id',(p_input->>'policy_epoch')::INTEGER,(p_input->>'expires_at')::BIGINT);
 WHEN 'consume_oauth' THEN
  DELETE FROM oauth_transactions WHERE state_hash=v_hash AND verifier_hash=p_input->>'verifier' AND expires_at>v_now RETURNING to_jsonb(oauth_transactions.*) INTO result;
 WHEN 'github_member' THEN
  SELECT to_jsonb(m) INTO result FROM members m JOIN member_identities i ON m.id=i.member_id WHERE i.provider='github' AND i.provider_user_id=v_id;
 WHEN 'bind_github' THEN
  PERFORM id FROM access_policy WHERE id=1 FOR UPDATE;
  SELECT m.* INTO member_row FROM members m JOIN member_identities i ON m.id=i.member_id WHERE i.provider='github' AND i.provider_user_id=p_input->>'github_id';
  IF FOUND THEN
   IF member_row.status<>'active' THEN RAISE EXCEPTION 'authentication_required'; END IF;
   result:=to_jsonb(member_row.id);
  ELSE
   BEGIN
    IF p_input->>'bootstrap_member_id' IS NOT NULL THEN
     UPDATE members SET status='active',email_verified=1,revision=revision+1 WHERE id=v_id AND role='owner' AND status='pending_verification' AND normalized_email=p_input->>'email';
     IF NOT FOUND THEN RAISE EXCEPTION 'identity_binding_failed'; END IF;
    ELSE
     IF p_input->>'invitation_hash' IS NULL THEN RAISE EXCEPTION 'invitation_required'; END IF;
     UPDATE invitations SET consumed_at=v_now WHERE token_hash=p_input->>'invitation_hash' AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>v_now AND (email IS NULL OR email=p_input->>'email') AND EXISTS(SELECT 1 FROM members WHERE id=invitations.created_by AND status='active' AND (role IN('owner','admin') OR (SELECT member_invitations FROM access_policy WHERE id=1)=1)) AND EXISTS(SELECT 1 FROM access_policy WHERE id=1 AND invitations_enabled=1 AND (SELECT count(*) FROM members)<member_limit);
     IF NOT FOUND THEN RAISE EXCEPTION 'identity_binding_failed'; END IF;
     INSERT INTO members(id,normalized_email,display_name,role,status,email_verified,created_at) VALUES(v_id,p_input->>'email',p_input->>'name','member','active',1,p_input->>'created_at');
    END IF;
    INSERT INTO member_identities(provider,provider_user_id,member_id) SELECT 'github',p_input->>'github_id',v_id WHERE EXISTS(SELECT 1 FROM auth_policy WHERE github_enabled=1 AND github_epoch=v_epoch);
    IF NOT FOUND THEN RAISE EXCEPTION 'identity_binding_failed'; END IF;
    INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',v_id,'auth.github_bound',v_id,p_input->>'created_at',p_request_id);
   EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'identity_binding_failed'; END;
   result:=to_jsonb(v_id);
  END IF;
 ELSE RAISE EXCEPTION 'database_feature_unavailable' USING ERRCODE='22023';
 END CASE;
 RETURN result;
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
   SELECT s.public_id AS id,s.device,s.last_active_at,s.method,s.created_at,s.expires_at,CASE WHEN s.token_hash=p->>'hash' THEN 1 ELSE 0 END AS current FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id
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

CREATE OR REPLACE FUNCTION member_directory_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;
BEGIN
 IF p_action<>'public_members' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 WITH page AS MATERIALIZED(
  SELECT m.id,m.display_name,m.bio,m.role,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id ~ '^[1-9][0-9]{0,15}$') AS avatar_url FROM members m WHERE m.status='active' AND m.id>COALESCE(p_input->>'cursor','')
   AND (p_input->>'id' IS NULL OR m.id=p_input->>'id')
   AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id' AND (actor.role<>'member' OR g.status='active')))
   ORDER BY m.id LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(m)||jsonb_build_object(
   'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id),'[]'::JSONB) FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id AND g.status='active' WHERE gm.member_id=m.id),
   'visible_share_count',(SELECT count(*) FROM sources s WHERE s.owner_id=m.id AND s.visibility<>'private' AND s.status='active' AND (s.kind='managed' OR EXISTS(SELECT 1 FROM source_snapshots n WHERE n.id=s.snapshot_id AND n.source_id=s.id)) AND source_visible_v1(s,actor.id,NULL))
 ) ORDER BY m.id),'[]'::JSONB) INTO result FROM page m;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION member_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;target members%ROWTYPE;result JSONB;v_id TEXT:=p_input->>'id';v_role TEXT:=p_input->>'role';v_status TEXT:=p_input->>'status';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('managed_members','managed_member','member_access','member_update') THEN 'members:manage' WHEN p_action='member_profile' THEN 'profile:write' WHEN p_action='member_avatar' THEN 'authenticated' END,CASE WHEN p_action IN('managed_member','member_access','member_update') THEN 'members' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action IN('managed_members','managed_member','member_access','member_update') AND actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 CASE p_action
 WHEN 'managed_members' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM (
   SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at FROM members m
   WHERE TRUE AND m.id>COALESCE(p_input->>'cursor','') AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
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
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'member.profile_updated',actor.id,p_input->>'created_at',p_request_id);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION group_catalog_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;r JSONB:=p_input->'receipt';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='groups_list' THEN 'groups:read' ELSE 'groups:manage' END);
 IF NOT FOUND OR (p_action<>'groups_list' AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 CASE p_action
 WHEN 'groups_list' THEN
  WITH page AS MATERIALIZED(SELECT g.* FROM member_groups g WHERE g.id>COALESCE(p_input->>'cursor','') AND (actor.role<>'member' OR g.status='active') ORDER BY g.id LIMIT 51)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'status',g.status,'revision',g.revision,
    'member_ids',(SELECT COALESCE(jsonb_agg(m.id ORDER BY m.id),'[]'::JSONB) FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id),
    'member_preview',(SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.display_name,v.id),'[]'::JSONB) FROM (SELECT m.id,m.display_name,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id ~ '^[1-9][0-9]{0,15}$') AS avatar_url FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.display_name,m.id LIMIT 3) v)) ORDER BY g.id),'[]'::JSONB) INTO result FROM page g;
 WHEN 'group_create' THEN
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'group' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO member_groups(id,name,created_by,created_at) VALUES(p_input->>'id',p_input->>'name',actor.id,p_input->>'created_at');
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','group',r->>'resource_id',r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'group.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'group_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN g.status='active' THEN 1 ELSE 0 END) INTO result FROM operation_receipts o LEFT JOIN member_groups g ON g.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='group' AND (g.created_by=actor.id OR EXISTS(SELECT 1 FROM audit_events a WHERE a.resource_id=o.resource_id AND a.action='group.created' AND a.actor_id=actor.id));
 WHEN 'group_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o WHERE o.resource_kind='group' AND o.expires_at<=v_now AND (o.response_sealed IS NOT NULL OR o.response_json IS NOT NULL) ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o WHERE o.resource_kind='group' AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
