-- Audit payloads and order keys for the current model's two UTC ISO formats.
ALTER TABLE audit_events ADD COLUMN error_code TEXT;
ALTER TABLE audit_events ADD COLUMN task_id TEXT;
ALTER TABLE audit_events ADD COLUMN resource_revision INTEGER CHECK(resource_revision IS NULL OR resource_revision>0);
ALTER TABLE audit_events ADD COLUMN created_at_order TEXT GENERATED ALWAYS AS (CASE WHEN length(created_at)=20 THEN left(created_at,19)||'.000Z' ELSE created_at END) STORED;
CREATE INDEX audit_events_order ON audit_events(created_at_order DESC,id DESC);
CREATE INDEX audit_events_actor_order ON audit_events(actor_id,created_at_order DESC,id DESC);
CREATE OR REPLACE FUNCTION governance_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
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
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'site.updated','instance',p_input->>'created_at',p_request_id);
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
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'api_key.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'key_revoke' THEN
  UPDATE api_keys SET revoked_at=COALESCE(revoked_at,v_now) WHERE id=p_input->>'id' AND member_id=actor.id;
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
CREATE FUNCTION audit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;f JSONB:=p_input->'filters';actor members%ROWTYPE;result JSONB;admin BOOLEAN:=p_action='audit_admin';key_policy JSONB;key_scopes JSONB;
BEGIN
 IF p_action NOT IN('audit_admin','activity_personal') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN admin THEN 'site:manage' ELSE 'activity:read' END);
 IF NOT FOUND OR (admin AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT resource_policy::JSONB,scopes::JSONB INTO key_policy,key_scopes FROM api_keys WHERE token_hash=p->>'hash';END IF;
 WITH classified AS (
  SELECT e.*,CASE WHEN action LIKE '%.failed' OR action LIKE '%\_failed' ESCAPE '\' THEN 'failed' WHEN action='subscription.generation_requested' OR action LIKE '%.queued' OR action LIKE '%\_queued' ESCAPE '\' THEN 'queued' WHEN action LIKE '%.cancelled' OR action LIKE '%\_cancelled' ESCAPE '\' THEN 'cancelled' WHEN action LIKE '%.succeeded' OR action LIKE '%\_succeeded' ESCAPE '\' THEN 'succeeded' ELSE 'recorded' END AS result FROM audit_events e
 ),events AS MATERIALIZED (
  SELECT e.* FROM classified e WHERE (admin OR e.actor_id=actor.id)
  AND (f->>'object' IS NULL OR split_part(e.action,'.',1)=f->>'object') AND (f->>'resource_id' IS NULL OR e.resource_id=f->>'resource_id')
  AND (f->>'from' IS NULL OR e.created_at_order>=f->>'from') AND (f->>'to' IS NULL OR e.created_at_order<f->>'to')
  AND (NOT admin OR f->>'actor_id' IS NULL OR e.actor_id=f->>'actor_id') AND (NOT admin OR f->>'result' IS NULL OR e.result=f->>'result')
  AND (COALESCE(p_input->>'cursor','')='' OR (e.created_at_order,e.id)<(SELECT created_at_order,id FROM audit_events WHERE id=p_input->>'cursor' AND (admin OR actor_id=actor.id)))
  ORDER BY e.created_at_order DESC,e.id DESC LIMIT 51
 ),targets AS (
  -- Identity targets; business targets below reuse current authorization.
  SELECT e.id AS event_id,'member'::TEXT AS kind,m.id,m.display_name AS name FROM events e JOIN members m ON m.id=e.resource_id WHERE e.action LIKE 'member.%' AND m.status='active' AND (p->>'kind'='session' OR key_scopes ? 'members:read')
  UNION ALL SELECT e.id,'account',m.id,m.display_name FROM events e JOIN members m ON m.id=e.resource_id WHERE (e.action LIKE 'auth.%' OR e.action LIKE 'sessions.%') AND m.id=actor.id AND p->>'kind'='session'
  UNION ALL SELECT e.id,'api_key',k.id,k.name FROM events e JOIN api_keys k ON k.id=e.resource_id WHERE e.action LIKE 'api_key.%' AND k.member_id=actor.id AND p->>'kind'='session'
  UNION ALL SELECT e.id,'invitation',i.id,NULL::TEXT FROM events e JOIN invitations i ON i.id=e.resource_id WHERE e.action LIKE 'invitation.%' AND actor.role IN('owner','admin') AND (actor.role='owner' OR i.created_by=actor.id) AND (p->>'kind'='session' OR key_scopes ? 'invitations:manage')
  UNION ALL SELECT e.id,'site','instance',i.site_name FROM events e CROSS JOIN instance_state i WHERE (e.action LIKE 'site.%' OR e.action LIKE 'instance.%') AND i.id=1 AND actor.role IN('owner','admin') AND (p->>'kind'='session' OR key_scopes ? 'site:manage')
  UNION ALL SELECT e.id,'group',g.id,g.name FROM events e JOIN member_groups g ON g.id=e.resource_id WHERE e.action LIKE 'group.%' AND (g.status='active' OR actor.role IN('owner','admin')) AND (p->>'kind'='session' OR ((key_scopes ? 'groups:read') AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(key_policy->'groups'->'existing_ids') v WHERE v=g.id)))
 )
 SELECT COALESCE(jsonb_agg(CASE WHEN admin THEN jsonb_build_object('id',e.id,'actor_id',e.actor_id,'actor_name',m.display_name,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'request_id',e.request_id,'task_id',e.task_id,'resource_revision',e.resource_revision,'target',NULL) ELSE jsonb_build_object('id',e.id,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'target_kind',COALESCE(t.kind,gen.kind),'target_id',COALESCE(t.id,gen.id),'target_name',COALESCE(t.name,gen.name),'target_parent_id',gen.parent_id,'target_version',gen.version) END ORDER BY e.created_at_order DESC,e.id DESC),'[]'::JSONB) INTO result FROM events e LEFT JOIN members m ON m.id=e.actor_id LEFT JOIN targets t ON t.event_id=e.id LEFT JOIN LATERAL (
 SELECT CASE WHEN g.sequence IS NOT NULL THEN 'subscription_generation' ELSE 'subscription' END AS kind,s.id,s.name,g.sequence AS version,NULL::TEXT AS parent_id FROM subscriptions s
 LEFT JOIN subscription_generation_requests req ON req.id=e.id AND req.subscription_id=s.id
 LEFT JOIN subscription_generations g ON g.subscription_id=s.id AND (g.task_id=e.id OR g.sequence=req.generation_sequence)
 WHERE s.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.%' AND e.action NOT LIKE 'subscription.link_%'
 AND (p->>'kind'='session' OR ((key_scopes ? 'subscriptions:read') AND (key_policy->'subscriptions'->'existing_ids' ? s.id)))
 UNION ALL
 SELECT 'source',src.id,src.name,NULL::INTEGER,NULL::TEXT FROM sources src
 WHERE src.id=e.resource_id AND e.action LIKE 'source.%' AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 UNION ALL
 SELECT 'recipe',r.id,r.name,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id),NULL::TEXT FROM recipes r
 WHERE r.id=e.resource_id AND r.owner_id=actor.id AND e.action LIKE 'recipe.%'
 AND (p->>'kind'='session' OR ((key_scopes ? 'recipes:read') AND (key_policy->'recipes'->'existing_ids' ? r.id)))
 UNION ALL
 SELECT 'subscription_link',l.id,l.label,NULL::INTEGER,s.id FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id
 WHERE l.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.link_%'
 AND (p->>'kind'='session' OR ((key_scopes ? 'subscriptions:read') AND (key_policy->'subscriptions'->'existing_ids' ? s.id)))
 )gen ON TRUE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION audit_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION audit_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION audit_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $grant$;
CREATE OR REPLACE FUNCTION member_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;target members%ROWTYPE;result JSONB;v_id TEXT:=p_input->>'id';v_role TEXT:=p_input->>'role';v_status TEXT:=p_input->>'status';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('managed_members','managed_member','member_access','member_update') THEN 'members:manage' WHEN p_action='member_profile' THEN 'profile:write' WHEN p_action='member_avatar' THEN 'members:read' END,CASE WHEN p_action IN('managed_member','member_access','member_update') THEN 'members' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action IN('managed_members','managed_member','member_access','member_update') AND actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action='managed_members' AND p->>'kind'='key' AND p_input->>'group_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM api_keys k,jsonb_array_elements_text(k.resource_policy::JSONB->'groups'->'existing_ids') ids WHERE k.token_hash=p->>'hash' AND ids=p_input->>'group_id') THEN RETURN jsonb_build_object('error','forbidden');END IF;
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
