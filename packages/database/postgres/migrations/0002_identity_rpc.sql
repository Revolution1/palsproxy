-- Fixed domain actions. No client-supplied SQL, identifiers or transaction fragments.
CREATE FUNCTION identity_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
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
  SELECT to_jsonb(s) INTO result FROM (SELECT m.*,s.method,s.policy_epoch,s.credential_version,s.created_at,s.expires_at,p.version AS current_version FROM sessions s JOIN members m ON m.id=s.member_id LEFT JOIN password_credentials p ON p.member_id=m.id WHERE s.token_hash=v_hash AND s.revoked_at IS NULL AND s.expires_at>v_now) s;
 WHEN 'revoke' THEN
  UPDATE sessions SET revoked_at=v_now WHERE token_hash=v_hash AND revoked_at IS NULL;
 WHEN 'issue' THEN
  INSERT INTO sessions(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at)
  SELECT v_hash,id,p_input->>'method',v_epoch,(p_input->>'version')::INTEGER,v_now,v_now+(p_input->>'days')::INTEGER*86400 FROM members WHERE id=v_id AND status='active'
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
REVOKE ALL ON FUNCTION identity_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
-- Provider-specific roles are optional; ordinary PostgreSQL installations remain supported.
DO $grant$
DECLARE target TEXT;
BEGIN
 FOREACH target IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=target) THEN EXECUTE format('REVOKE ALL ON FUNCTION identity_v1(TEXT,JSONB,TEXT) FROM %I',target); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO service_role',current_schema());
  GRANT SELECT ON schema_meta TO service_role;
  GRANT SELECT,INSERT,UPDATE,DELETE ON members,instance_state,audit_events,access_policy,auth_policy,password_credentials,member_identities,sessions,auth_rate_limits,invitations,oauth_transactions TO service_role;
  GRANT EXECUTE ON FUNCTION identity_v1(TEXT,JSONB,TEXT) TO service_role;
 END IF;
END $grant$;
