-- Member API keys use current account and domain authorization.
-- Domain checks use the current member, ownership, sharing and management role.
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

CREATE OR REPLACE FUNCTION business_actor_v1(p JSONB,p_now BIGINT,p_scope TEXT,p_resource TEXT DEFAULT NULL,p_id TEXT DEFAULT NULL) RETURNS SETOF members LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $actor$
DECLARE k api_keys%ROWTYPE;m members%ROWTYPE;
BEGIN
 IF p->>'kind'='session' THEN RETURN QUERY SELECT * FROM session_actor_v1(p,p_now);RETURN;END IF;
 IF p->>'kind' IS DISTINCT FROM 'key' OR p_scope IS NULL THEN RETURN;END IF;
 SELECT * INTO m FROM members WHERE id=p->>'id' AND role=p->>'role' AND status='active' FOR SHARE;
 IF NOT FOUND THEN RETURN;END IF;
 SELECT * INTO k FROM api_keys WHERE member_id=m.id AND token_hash=p->>'hash' AND id=p->>'key_id' AND revoked_at IS NULL AND expires_at>p_now FOR SHARE;
 IF NOT FOUND THEN RETURN;END IF;
 RETURN NEXT m;
END $actor$;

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
 WHEN 'keys_list' THEN SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM(SELECT id,name,created_at,expires_at,revoked_at,last_used_at FROM api_keys WHERE member_id=actor.id AND id>COALESCE(p_input->>'cursor','') ORDER BY id LIMIT 51) t;
 WHEN 'key_create' THEN
  -- Member lock serializes key count admission and member role/status changes.
  PERFORM id FROM members WHERE id=actor.id FOR UPDATE;
  PERFORM id FROM access_policy WHERE id=1 FOR SHARE;
  IF (cfg->>'expires_in_days')::INTEGER NOT BETWEEN 1 AND (SELECT key_days FROM access_policy WHERE id=1) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM api_keys WHERE member_id=actor.id AND revoked_at IS NULL AND expires_at>v_now)>=20 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'api_key' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO api_keys(id,member_id,name,token_hash,created_at,expires_at) VALUES(p_input->>'id',actor.id,cfg->>'name',p_input->>'hash',(p_input->>'created_epoch')::BIGINT,(p_input->>'created_epoch')::BIGINT+(cfg->>'expires_in_days')::INTEGER*86400);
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

CREATE OR REPLACE FUNCTION audit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;f JSONB:=p_input->'filters';actor members%ROWTYPE;result JSONB;admin BOOLEAN:=p_action='audit_admin';
BEGIN
 IF p_action NOT IN('audit_admin','activity_personal') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN admin THEN 'site:manage' ELSE 'activity:read' END);
 IF NOT FOUND OR (admin AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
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
  SELECT e.id AS event_id,'member'::TEXT AS kind,m.id,m.display_name AS name FROM events e JOIN members m ON m.id=e.resource_id WHERE e.action LIKE 'member.%' AND m.status='active'
  UNION ALL SELECT e.id,'account',m.id,m.display_name FROM events e JOIN members m ON m.id=e.resource_id WHERE (e.action LIKE 'auth.%' OR e.action LIKE 'sessions.%') AND m.id=actor.id
  UNION ALL SELECT e.id,'api_key',k.id,k.name FROM events e JOIN api_keys k ON k.id=e.resource_id WHERE e.action LIKE 'api_key.%' AND k.member_id=actor.id
  UNION ALL SELECT e.id,'invitation',i.id,NULL::TEXT FROM events e JOIN invitations i ON i.id=e.resource_id WHERE e.action LIKE 'invitation.%' AND actor.role IN('owner','admin') AND (actor.role='owner' OR i.created_by=actor.id)
  UNION ALL SELECT e.id,'site','instance',i.site_name FROM events e CROSS JOIN instance_state i WHERE (e.action LIKE 'site.%' OR e.action LIKE 'instance.%') AND i.id=1 AND actor.role IN('owner','admin')
  UNION ALL SELECT e.id,'group',g.id,g.name FROM events e JOIN member_groups g ON g.id=e.resource_id WHERE e.action LIKE 'group.%' AND (g.status='active' OR actor.role IN('owner','admin'))
 )
 SELECT COALESCE(jsonb_agg(CASE WHEN admin THEN jsonb_build_object('id',e.id,'actor_id',e.actor_id,'actor_name',m.display_name,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'request_id',e.request_id,'task_id',e.task_id,'resource_revision',e.resource_revision,'target',NULL) ELSE jsonb_build_object('id',e.id,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'target_kind',COALESCE(t.kind,gen.kind),'target_id',COALESCE(t.id,gen.id),'target_name',COALESCE(t.name,gen.name),'target_parent_id',gen.parent_id,'target_version',gen.version) END ORDER BY e.created_at_order DESC,e.id DESC),'[]'::JSONB) INTO result FROM events e LEFT JOIN members m ON m.id=e.actor_id LEFT JOIN targets t ON t.event_id=e.id LEFT JOIN LATERAL (
 SELECT CASE WHEN g.sequence IS NOT NULL THEN 'subscription_generation' ELSE 'subscription' END AS kind,s.id,s.name,g.sequence AS version,NULL::TEXT AS parent_id FROM subscriptions s
 LEFT JOIN subscription_generation_requests req ON req.id=e.id AND req.subscription_id=s.id
 LEFT JOIN subscription_generations g ON g.subscription_id=s.id AND (g.task_id=e.id OR g.sequence=req.generation_sequence)
 WHERE s.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.%' AND e.action NOT LIKE 'subscription.link_%'

 UNION ALL
 SELECT 'source',src.id,src.name,NULL::INTEGER,NULL::TEXT FROM sources src
 WHERE src.id=e.resource_id AND e.action LIKE 'source.%' AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 UNION ALL
 SELECT 'recipe',r.id,r.name,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id),NULL::TEXT FROM recipes r
 WHERE r.id=e.resource_id AND r.owner_id=actor.id AND e.action LIKE 'recipe.%'
 UNION ALL
 SELECT 'subscription_link',l.id,l.label,NULL::INTEGER,s.id FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id
 WHERE l.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.link_%'

 )gen ON TRUE;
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
    'member_preview',(SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.display_name,v.id),'[]'::JSONB) FROM (SELECT m.id,m.display_name,m.avatar_hash FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.display_name,m.id LIMIT 3) v)) ORDER BY g.id),'[]'::JSONB) INTO result FROM page g;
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

CREATE OR REPLACE FUNCTION source_visible_v1(s sources,p_member TEXT,p_key TEXT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $visible$
 SELECT s.deleted_at IS NULL AND EXISTS(SELECT 1 FROM members m WHERE m.id=s.owner_id AND m.status='active')
 AND (s.owner_id=p_member OR (s.status='active' AND NOT COALESCE(s.sharing->'excluded_member_ids','[]'::JSONB) ? p_member
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=p_member)))))
 AND (p_key IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p_key AND k.member_id=p_member AND k.revoked_at IS NULL AND k.expires_at>extract(epoch FROM clock_timestamp())));
$visible$;

CREATE OR REPLACE FUNCTION group_snapshot_v1(p JSONB,p_id TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $snapshot$
 SELECT jsonb_build_object(
  'group',jsonb_build_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
  'members',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id),'[]'::JSONB) FROM members),
  'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',mg.id,'status',mg.status,'members',(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB) FROM member_group_members WHERE group_id=mg.id)) ORDER BY mg.id),'[]'::JSONB) FROM member_groups mg),
  'sources',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',s.sharing->'excluded_member_ids','sharing_groups',s.sharing->'groups') ORDER BY s.id),'[]'::JSONB) FROM sources s WHERE s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=p_id) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END))
 ) FROM member_groups g WHERE g.id=p_id;
$snapshot$;

CREATE OR REPLACE FUNCTION group_change_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;v_id TEXT:=p_input->>'id';cfg JSONB:=p_input->'input';members_input JSONB;current_snapshot JSONB;result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'groups:manage','groups',v_id);
 IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='group_snapshot' OR p_input->>'snapshot' IS NOT NULL THEN
  current_snapshot:=group_snapshot_v1(p,v_id);
  IF current_snapshot IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='group_snapshot' THEN RETURN jsonb_build_object('data',current_snapshot::TEXT);END IF;
  IF current_snapshot IS DISTINCT FROM (p_input->>'snapshot')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='group_delete' AND p_input->>'snapshot' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 members_input:=CASE WHEN p_action='group_members' THEN p_input->'member_ids' ELSE cfg->'member_ids' END;
 IF members_input IS NOT NULL AND ((SELECT count(*) FROM members WHERE status='active' AND id IN(SELECT jsonb_array_elements_text(members_input)))<>jsonb_array_length(members_input) OR (p_action='group_update' AND cfg->>'status'<>'active')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 CASE p_action
 WHEN 'group_update' THEN
  UPDATE member_groups SET name=cfg->>'name',status=cfg->>'status',revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER AND (members_input IS NULL OR status='active');
 WHEN 'group_members' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER AND status='active';
 WHEN 'group_delete' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='group_delete' THEN
  UPDATE sources s SET visibility=CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END,
    sharing=jsonb_set(jsonb_set(sharing,'{visibility}',to_jsonb(CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END)),'{groups}',(SELECT COALESCE(jsonb_agg(x),'[]'::JSONB) FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'<>v_id)),revision=revision+1
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=v_id);
  DELETE FROM source_group_grants WHERE group_id=v_id;
  DELETE FROM member_group_members WHERE group_id=v_id;
  DELETE FROM member_groups WHERE id=v_id;
 ELSIF members_input IS NOT NULL THEN
  DELETE FROM member_group_members WHERE group_id=v_id;
  INSERT INTO member_group_members(group_id,member_id) SELECT v_id,jsonb_array_elements_text(members_input);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE p_action WHEN 'group_delete' THEN 'group.deleted' WHEN 'group_members' THEN 'group.members_updated' ELSE 'group.updated' END,v_id,p_input->>'created_at',p_request_id);
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_write_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;
 v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';
 v_source JSONB:=p_input->'source';v_snapshot JSONB:=p_input->'snapshot';v_plan JSONB:=p_input->'plan';
 r JSONB:=p_input->'receipt';cfg usage_policy%ROWTYPE;v_group JSONB;v_old sources%ROWTYPE;
 v_policy JSONB:=COALESCE(p_input->'distribution','{"enabled":false,"max_unique_ips":5,"window_seconds":21600}'::JSONB);
BEGIN
 IF p_action NOT IN('source_create','source_replace') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p->>'kind'='source_refresh' AND (p_action<>'source_replace' OR p_input->'edit' IS NOT NULL OR p_input->'job' IS NULL OR p_input->'job'->>'refresh_generation' IS DISTINCT FROM p->'authority'->>'generation' OR p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO actor FROM source_actor_v1(p,v_now,'sources:write',CASE WHEN p_action='source_replace' THEN v_id END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 IF p_action='source_create' THEN
  IF v_source->>'kind' NOT IN('manual','subscription_url') OR v_source->>'owner_id' IS DISTINCT FROM actor.id OR v_source->>'id' IS DISTINCT FROM v_id OR v_source->>'snapshot_id' IS DISTINCT FROM v_snapshot->>'id' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM sources WHERE owner_id=actor.id AND kind<>'managed' AND deleted_at IS NULL)>=cfg.sources_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF v_source->>'kind'='subscription_url' AND (p_input->>'sealed_url' IS NULL OR p_input->'job'->>'source_id' IS DISTINCT FROM v_id OR p_input->'job'->>'authorization_sealed' IS NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,status,snapshot_id,created_at)
   VALUES(v_id,actor.id,v_source->>'name',v_source->>'kind',v_source->'sharing'->>'visibility',v_source->'sharing',v_source->'record','active',v_snapshot->>'id',v_source->>'created_at');
  INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES(v_id,actor.id,(v_policy->>'enabled')::BOOLEAN::INTEGER,(v_policy->>'max_unique_ips')::INTEGER,(v_policy->>'window_seconds')::INTEGER);
  INSERT INTO source_limit_bindings VALUES(v_id,v_id);
  FOR v_group IN SELECT value FROM jsonb_array_elements(v_source->'sharing'->'groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=v_group->>'id' AND status='active' AND revision=(v_group->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(v_group->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=v_group->>'id' AND gm.member_id=mid)) THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO source_group_grants SELECT v_id,v_group->>'id',value FROM jsonb_array_elements_text(v_group->'member_ids');
  END LOOP;
 ELSE
  SELECT * INTO v_old FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF v_old.kind='managed' OR (v_old.kind='subscription_url' AND (p_input->'remote' IS NULL OR p_input->'job' IS NULL)) THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
  IF v_old.kind='subscription_url' AND v_old.refresh_paused THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF v_old.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR v_old.status<>'active' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'edit' IS NOT NULL THEN
   IF v_old.kind<>'manual' OR p_input->'edit'->>'action' NOT IN('source.node_added','source.node_updated','source.node_deleted') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   IF p_input->'edit'->>'action' IN('source.node_updated','source.node_deleted') AND (p_input->'edit'->'impact' IS NULL OR source_impact_v1(v_id,p_input->'edit'->'impact'->>'nodeId') IS DISTINCT FROM p_input->'edit'->'impact'->'snapshot') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_input->'edit'->>'action'='source.node_added' AND (r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
  IF p_input->'job' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=p_input->'job'->>'id' AND j.source_id=v_id AND j.expected_revision=v_old.revision AND j.state='running' AND j.lease_token=p_input->'job'->>'lease_token' AND j.lease_until>v_now AND j.refresh_generation IS NOT DISTINCT FROM (p_input->'job'->>'refresh_generation')::INTEGER AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=v_id AND rs.generation=j.refresh_generation AND source_refresh_valid_v1(rs,v_now))) FOR UPDATE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE source_sync_jobs SET previous_snapshot_id=v_old.snapshot_id WHERE id=p_input->'job'->>'id';
  END IF;
  UPDATE sources SET snapshot_id=v_snapshot->>'id',revision=revision+1 WHERE id=v_id;
 END IF;
 INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(v_snapshot->>'id',v_id,v_snapshot->>'sealed_nodes',(v_snapshot->>'safe_nodes')::JSONB,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
 PERFORM source_identity_commit_v1(actor.id,v_id,v_snapshot->>'id',v_plan);
 IF p_action='source_create' THEN
  IF v_source->>'kind'='subscription_url' THEN
   INSERT INTO source_remote(source_id,sealed_url,input_format,sealed_headers,header_names) VALUES(v_id,p_input->>'sealed_url',v_source->'remote'->>'input_format',p_input->>'sealed_headers',v_source->'remote'->'header_names');
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,created_at) VALUES(p_input->'job'->>'id',v_id,1,'queued',p_input->'job'->>'authorization_sealed',v_now);
  END IF;
  IF v_source->'remote'->'refresh'->>'interval_seconds' IS NOT NULL THEN PERFORM source_refresh_configure_v1(p,v_id,(v_source->'remote'->'refresh'->>'interval_seconds')::INTEGER,v_now);END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'edit'->>'action'='source.node_added' THEN
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'remote' IS NOT NULL THEN
  UPDATE source_remote SET sealed_url=COALESCE(p_input->'remote'->>'sealedUrl',sealed_url),sealed_headers=COALESCE(p_input->'remote'->>'sealedHeaders',sealed_headers),header_names=COALESCE(p_input->'remote'->'headerNames',header_names),format=p_input->'remote'->>'format',subscription_usage=p_input->'remote'->'usage',last_success_at=v_now,checked_at=v_now,last_error=NULL WHERE source_id=v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
  PERFORM source_refresh_finish_v1(p_input->'job',TRUE,NULL,v_now);
  UPDATE source_sync_jobs SET result_snapshot_id=v_snapshot->>'id',state='succeeded',finished_at=v_now,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=p_input->'job'->>'id';
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->'job'->>'id',actor.id,'source.sync_succeeded',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id') ON CONFLICT(id) DO NOTHING;
 END IF;
 IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id,resource_revision) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_create' THEN 'source.created' ELSE COALESCE(p_input->'edit'->>'action','source.nodes_replaced') END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id',CASE WHEN p_action='source_replace' THEN (p_input->>'revision')::INTEGER+1 END);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_read_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_key TEXT;
 member_catalog BOOLEAN := p->>'kind' IN ('session','key') AND COALESCE((p_input->>'member_catalog')::BOOLEAN,FALSE);
BEGIN
 IF p_action NOT IN('sources_list','source_snapshot') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 -- The catalog and built-in redacted preview follow current member access.
 -- Only the current active snapshot can be used by the preview.
 IF member_catalog THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSIF p->>'kind'='subscription_generation' THEN SELECT * INTO actor FROM generation_actor_v1(p);ELSIF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE
 SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');
 END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' AND NOT member_catalog THEN v_key:=p->>'key_id';END IF;
 IF p_action='source_snapshot' THEN
  SELECT jsonb_build_object('id',n.id,'sealed_nodes',n.sealed_nodes,'safe_nodes',n.safe_nodes::TEXT) INTO result
  FROM source_snapshots n JOIN sources s ON s.id=n.source_id
  WHERE s.id=p_input->>'source_id' AND n.id=p_input->>'snapshot_id'
    AND (NOT member_catalog OR (n.id=s.snapshot_id AND s.status='active' AND NOT s.distribution_paused)) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id ELSE source_visible_v1(s,actor.id,v_key) END);
 ELSE
  WITH page AS MATERIALIZED(
   SELECT s.*,m.display_name,CASE WHEN s.kind='managed' THEN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',ni.id,'name',ni.name,'protocol',CASE ni.protocol WHEN 'shadowsocks' THEN 'ss' ELSE ni.protocol END) ORDER BY ni.id),'[]'::JSONB) FROM source_managed_nodes mb JOIN node_instances ni ON ni.id=mb.node_id WHERE mb.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0) ELSE n.safe_nodes END AS safe_nodes FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id
   WHERE (s.kind='managed' OR n.id IS NOT NULL) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id ELSE source_visible_v1(s,actor.id,v_key) END)
   AND (CASE WHEN p_input->>'id' IS NULL THEN s.id>COALESCE(p_input->>'cursor','') ELSE s.id=p_input->>'id' END)
   AND (p_input->>'owner_id' IS NULL OR s.owner_id=p_input->>'owner_id')
   AND (p_input->>'q' IS NULL OR strpos(lower(s.name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'kind' IS NULL OR s.kind=p_input->>'kind')
   AND (p_input->>'status' IS NULL OR s.status=p_input->>'status')
   AND (COALESCE(p_input->>'view','all') NOT IN('mine','shared') OR s.owner_id=actor.id)
   AND (COALESCE(p_input->>'view','all')<>'friends' OR s.owner_id<>actor.id)
   AND (COALESCE(p_input->>'view','all') NOT IN('shared','visible_shared') OR (s.visibility<>'private' AND s.status='active'))
   ORDER BY s.id LIMIT 51
  ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'owner_id',s.owner_id,'owner_name',s.display_name,'name',s.name,'kind',s.kind,'purposes',s.purposes,'sharing',s.sharing,'record',CASE WHEN s.kind='managed' THEN (SELECT machine.record::JSONB FROM machine_managed_sources link JOIN machines machine ON machine.id=link.machine_id AND machine.owner_id=s.owner_id WHERE link.source_id=s.id) ELSE s.record END,'status',s.status,'revision',s.revision,'snapshot_id',s.snapshot_id,'created_at',s.created_at,'refresh_paused',s.refresh_paused,'distribution_paused',s.distribution_paused,'managed_machine_id',(SELECT machine_id FROM machine_managed_sources WHERE source_id=s.id),'remote',(SELECT jsonb_build_object('last_success_at',r.last_success_at,'usage',r.subscription_usage,'checked_at',r.checked_at,'last_error',r.last_error,'format',r.format,'input_format',r.input_format,'header_names',r.header_names,'sync',(SELECT jsonb_build_object('id',j.id,'state',j.state,'created_at',j.created_at,'started_at',j.started_at,'finished_at',j.finished_at,'error_code',j.error_code,'eligible_at',CASE WHEN j.state='queued' OR (j.state='running' AND j.lease_until<=extract(epoch FROM clock_timestamp())) THEN (SELECT CASE WHEN a.attempted_at+u.refresh_minutes*60>extract(epoch FROM clock_timestamp()) THEN a.attempted_at+u.refresh_minutes*60 ELSE NULL END FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=s.id) ELSE NULL END) FROM source_sync_jobs j WHERE j.source_id=s.id ORDER BY j.created_at DESC,j.ordinal DESC LIMIT 1)) || COALESCE((SELECT jsonb_build_object('refresh',jsonb_build_object('interval_seconds',CASE WHEN rs.status='disabled' THEN NULL ELSE rs.interval_seconds END,'status',rs.status,'authorization',CASE WHEN rs.delegate_key_id IS NULL THEN 'owner' ELSE 'key' END,'next_run_at',rs.next_run_at,'last_attempt_at',rs.last_attempt_at,'consecutive_failures',rs.consecutive_failures,'blocked_reason',rs.blocked_reason)) FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) FROM source_remote r WHERE r.source_id=s.id),'nodes',(SELECT COALESCE(jsonb_agg(node.value || CASE WHEN meta.node_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('metadata',(jsonb_build_object('region',meta.region,'tags',meta.tags) || CASE WHEN meta.blocked_hostnames='[]'::JSONB THEN '{}'::JSONB ELSE jsonb_build_object('blocked_hostnames',meta.blocked_hostnames) END)) END ORDER BY node.ordinality),'[]'::JSONB) FROM jsonb_array_elements(s.safe_nodes) WITH ORDINALITY node(value,ordinality) LEFT JOIN source_node_metadata meta ON meta.source_id=s.id AND meta.node_id=node.value->>'id')) || COALESCE((SELECT jsonb_build_object('governance',jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at)) FROM source_governance g WHERE g.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) || CASE WHEN s.kind='managed' THEN jsonb_build_object('managed_ready', EXISTS(
    SELECT 1 FROM source_managed_nodes b JOIN node_instances ni ON ni.id=b.node_id JOIN machine_runtime mr ON mr.id=ni.machine_id
    JOIN node_config_versions cv ON cv.node_id=ni.id AND cv.sealed=1
      AND cv.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=ni.id AND sealed=1)
    JOIN node_version_members a ON a.node_id=ni.id AND a.revision=cv.revision AND a.member_id=actor.id
    WHERE b.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0 AND mr.owner_id=s.owner_id AND mr.enrollment_state='paired'
      AND mr.last_received_at BETWEEN to_char((statement_timestamp()-interval '90 seconds') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        AND to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      AND mr.heartbeat::JSONB->>'core_state'='running' AND (mr.heartbeat::JSONB->>'applied_revision')::BIGINT=mr.desired_revision
  )) ELSE '{}'::JSONB END ORDER BY s.id),'[]'::JSONB) INTO result FROM page s;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_access_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';n INTEGER;
BEGIN
 IF p->>'kind'='source_refresh' AND p_action<>'source_plan' THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO actor FROM source_actor_v1(p,v_now,CASE WHEN p_action='source_assert_node' AND NOT COALESCE((p_input->>'writing')::BOOLEAN,FALSE) THEN 'sources:read' ELSE 'sources:write' END,CASE WHEN p_action='source_assert_node' OR p->>'kind'='source_refresh' THEN v_id END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';ELSIF p->>'kind'='source_refresh' THEN SELECT ak.* INTO k FROM source_refresh_schedules rs JOIN api_keys ak ON ak.id=rs.delegate_key_id WHERE rs.source_id=p->'authority'->>'source_id';END IF;
 CASE p_action
 WHEN 'source_owner_name' THEN
  IF v_id<>actor.id THEN RETURN jsonb_build_object('error','forbidden');END IF;
  result:=to_jsonb(actor.display_name);
 WHEN 'source_plan' THEN
  result:=source_identity_plan_v1(actor.id,v_id,p_input->'keys');
 WHEN 'source_receipt' THEN
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN s.status='active' AND s.deleted_at IS NULL THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN sources s ON s.id=r.resource_id AND s.owner_id=actor.id WHERE r.id=p_input->>'receipt_id' AND r.resource_kind='source';
 WHEN 'source_clean_receipts' THEN
  n:=(p_input->>'limit')::INTEGER;
  IF n IS NULL OR n NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='source' AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at LIMIT n);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='source' AND created_at<v_now-604800 ORDER BY created_at LIMIT n);
 WHEN 'source_assert_node' THEN
  IF NOT EXISTS(SELECT 1 FROM sources WHERE id=v_id AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER AND snapshot_id=p_input->>'snapshot_id' AND kind='manual' AND deleted_at IS NULL) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_edit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;current_source sources%ROWTYPE;
 v_id TEXT:=p_input->>'id';edit JSONB:=p_input->'edit';sharing_changed BOOLEAN;g JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_update','source_record','source_metadata') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:write','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO current_source FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF current_source.kind='managed' AND p_action='source_record' THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
 IF current_source.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='source_metadata' THEN
  IF current_source.status<>'active' OR NOT (EXISTS(SELECT 1 FROM source_snapshots snap,jsonb_array_elements(snap.safe_nodes) node WHERE snap.id=current_source.snapshot_id AND snap.source_id=v_id AND node->>'id'=p_input->>'node_id') OR (current_source.kind='managed' AND EXISTS(SELECT 1 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=v_id AND n.id=p_input->>'node_id' AND n.archived_at IS NULL))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'source' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_id OR p_input->'receipt'->>'response_json' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE sources SET revision=revision+1 WHERE id=v_id;
  INSERT INTO source_node_metadata(source_id,node_id,region,tags,blocked_hostnames) VALUES(v_id,p_input->>'node_id',p_input->'metadata'->>'region',p_input->'metadata'->'tags',COALESCE(p_input->'metadata'->'blocked_hostnames','[]'::JSONB)) ON CONFLICT(source_id,node_id) DO UPDATE SET region=excluded.region,tags=excluded.tags,blocked_hostnames=excluded.blocked_hostnames;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','source',v_id,p_input->'receipt'->>'response_json',NULL,(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 ELSIF p_action='source_record' THEN
  UPDATE sources SET record=p_input->'record',revision=revision+1 WHERE id=v_id;
 ELSE
  sharing_changed:=current_source.sharing IS DISTINCT FROM edit->'sharing';
  IF sharing_changed THEN
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=g->>'id' AND status='active' AND revision=(g->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(g->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g->>'id' AND gm.member_id=mid)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',purposes=COALESCE(edit->'purposes',purposes),visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=CASE WHEN kind='managed' THEN record ELSE COALESCE(edit->'record',record) END,revision=revision+1 WHERE id=v_id;
  IF sharing_changed THEN
   DELETE FROM source_group_grants WHERE source_id=v_id;
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    INSERT INTO source_group_grants SELECT v_id,g->>'id',value FROM jsonb_array_elements_text(g->'member_ids');
   END LOOP;
  END IF;
 END IF;
 IF p_action='source_update' THEN UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);END IF;
 IF p_action='source_update' AND current_source.status IS DISTINCT FROM edit->>'status' THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_metadata' THEN 'source.node_metadata_updated' WHEN p_action='source_record' THEN 'source.record_updated' ELSE 'source.updated' END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_sync_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));p JSONB:=p_input->'principal';
 actor members%ROWTYPE;k api_keys%ROWTYPE;v_plan JSONB:=p_input->'headers'->'identities';cfg usage_policy%ROWTYPE;j source_sync_jobs%ROWTYPE;v_job JSONB:=p_input->'job';s sources%ROWTYPE;
 result JSONB;v_id TEXT:=p_input->>'id';v_limit INTEGER:=COALESCE((p_input->>'limit')::INTEGER,10);
BEGIN
 IF p_action NOT IN('source_history','source_import_settings','source_remote','source_enqueue','source_sync_claim','source_sync_authorize','source_sync_validate','source_sync_fail','source_sync_pending') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p_action IN('source_history','source_import_settings','source_remote','source_enqueue','source_sync_authorize') THEN
  IF p->>'kind'='source_refresh' AND p_action<>'source_remote' THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT * INTO actor FROM source_actor_v1(p,v_now,CASE WHEN p_action='source_history' THEN 'sources:read' ELSE 'sources:write' END,COALESCE(v_id,v_job->>'source_id'));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 END IF;
 IF p_action='source_history' THEN
  SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  WITH history AS (
   SELECT 'event:'||e.id AS id,'operation' AS kind,e.action,e.created_at_order AS created_at,NULL::TEXT AS state,NULL::TEXT AS error_code FROM audit_events e WHERE e.resource_id=v_id AND e.action LIKE 'source.%' AND NOT EXISTS(SELECT 1 FROM source_sync_jobs sj WHERE sj.id=e.id)
   UNION ALL SELECT 'sync:'||sj.id,'sync','source.sync_'||sj.state,to_char(to_timestamp(sj.finished_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),sj.state,sj.error_code FROM source_sync_jobs sj WHERE sj.source_id=v_id AND sj.state IN('succeeded','failed','cancelled')
  ),page AS(SELECT * FROM history h WHERE COALESCE(p_input->>'time','')='' OR (h.created_at,h.id)<(p_input->>'time',p_input->>'key') ORDER BY h.created_at DESC,h.id DESC LIMIT 51)
  SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page.created_at DESC,page.id DESC),'[]'::JSONB) INTO result FROM page;
 ELSIF p_action='source_remote' THEN
  SELECT jsonb_build_object('sealed_url',r.sealed_url,'input_format',r.input_format,'sealed_headers',r.sealed_headers) INTO result
   FROM source_remote r JOIN sources x ON x.id=r.source_id WHERE x.id=v_id AND x.owner_id=actor.id AND x.deleted_at IS NULL;
 ELSIF p_action='source_enqueue' THEN
  SELECT * INTO s FROM sources WHERE id=v_job->>'source_id' AND owner_id=actor.id AND revision=(v_job->>'expected_revision')::INTEGER AND kind='subscription_url' AND status='active' AND deleted_at IS NULL AND NOT refresh_paused FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF v_job->>'refresh_generation' IS NOT NULL OR v_job->>'authorization_sealed' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,replacement_sealed,replacement_headers_sealed,created_at)
   VALUES(v_job->>'id',s.id,s.revision,'queued',v_job->>'authorization_sealed',v_job->>'replacement_sealed',v_job->>'replacement_headers_sealed',v_now);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sync_queued',s.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 ELSIF p_action='source_import_settings' THEN
  SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER AND kind='subscription_url' AND status='active' AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR (v_job IS NOT NULL AND s.refresh_paused) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'headers' IS NOT NULL THEN
   IF p_input->'headers'->>'snapshotId' IS DISTINCT FROM s.snapshot_id THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
  UPDATE sources SET revision=revision+1 WHERE id=v_id;
  UPDATE source_remote SET input_format=p_input->>'input_format',sealed_headers=COALESCE(p_input->'headers'->>'sealed',sealed_headers),header_names=COALESCE(p_input->'headers'->'names',header_names) WHERE source_id=v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF p_input->'headers' IS NOT NULL THEN PERFORM source_identity_commit_v1(actor.id,v_id,s.snapshot_id,v_plan);END IF;
  IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
  PERFORM source_refresh_reconcile_v1(v_id,v_now);
  IF p_input ? 'refresh_interval' THEN PERFORM source_refresh_configure_v1(p,v_id,(p_input->>'refresh_interval')::INTEGER,v_now);END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) SELECT id,actor.id,'source.sync_cancelled',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM source_sync_jobs WHERE source_id=v_id AND state IN('queued','running') ON CONFLICT(id) DO NOTHING;
  UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_import_settings_changed',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_id AND state IN('queued','running');
  IF v_job IS NOT NULL THEN
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,created_at)
    VALUES(v_job->>'id',v_id,s.revision+1,'queued',v_job->>'authorization_sealed',v_now);
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.import_settings_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 ELSIF p_action='source_sync_pending' THEN
  IF v_limit<1 OR v_limit>256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',q.id)),'[]') INTO result FROM (SELECT id FROM source_sync_jobs WHERE state='queued' OR (state='running' AND lease_until<=v_now) ORDER BY created_at,id LIMIT v_limit) q;
 ELSIF p_action='source_sync_claim' THEN
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('data',NULL);END IF;
  -- Serialize per source, including two different queued jobs competing for its fetch interval.
  PERFORM pg_advisory_xact_lock(hashtextextended('source-fetch:'||j.source_id,0));
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_id FOR UPDATE;
  IF NOT (j.state='queued' OR (j.state='running' AND j.lease_until<=v_now)) OR EXISTS(SELECT 1 FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=j.source_id AND a.attempted_at+u.refresh_minutes*60>v_now) THEN RETURN jsonb_build_object('data',NULL);END IF;
  UPDATE source_sync_jobs SET state='running',started_at=COALESCE(started_at,v_now),lease_token=gen_random_uuid()::TEXT,lease_until=v_now+60,attempts=attempts+1 WHERE id=v_id RETURNING * INTO j;
  INSERT INTO source_fetch_attempts VALUES(j.source_id,v_now) ON CONFLICT(source_id) DO UPDATE SET attempted_at=excluded.attempted_at;
  result:=to_jsonb(j)-'ordinal'-'previous_snapshot_id'-'result_snapshot_id';
 ELSE
  SELECT * INTO j FROM source_sync_jobs WHERE id=v_job->>'id' AND state='running' AND lease_token=v_job->>'lease_token' AND lease_until>v_now AND source_id=v_job->>'source_id' AND expected_revision=(v_job->>'expected_revision')::INTEGER AND refresh_generation IS NOT DISTINCT FROM (v_job->>'refresh_generation')::INTEGER FOR UPDATE;
  IF NOT FOUND THEN
   IF p_action='source_sync_fail' THEN RETURN jsonb_build_object('data',NULL);END IF;
   RETURN jsonb_build_object('error','revision_conflict');
  END IF;
  IF p_action<>'source_sync_fail' AND j.refresh_generation IS NOT NULL AND NOT EXISTS(SELECT 1 FROM source_refresh_schedules rs JOIN sources src ON src.id=rs.source_id WHERE rs.source_id=j.source_id AND rs.generation=j.refresh_generation AND src.revision=j.expected_revision AND source_refresh_valid_v1(rs,v_now)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='source_sync_authorize' AND NOT EXISTS(SELECT 1 FROM sources WHERE id=j.source_id AND owner_id=actor.id AND revision=j.expected_revision AND status='active' AND deleted_at IS NULL AND NOT refresh_paused AND kind='subscription_url') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='source_sync_fail' THEN
   PERFORM source_refresh_finish_v1(v_job,FALSE,CASE WHEN p_input->>'code' IN('forbidden','storage_unavailable') THEN p_input->>'code' END,v_now);
   UPDATE source_sync_jobs SET state=CASE WHEN (p_input->>'cancelled')::BOOLEAN THEN 'cancelled' ELSE 'failed' END,finished_at=v_now,error_code=p_input->>'code',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=j.id;
   UPDATE source_remote SET checked_at=v_now,last_error=p_input->>'code' WHERE source_id=j.source_id AND EXISTS(SELECT 1 FROM sources WHERE id=j.source_id AND revision=j.expected_revision AND status='active' AND deleted_at IS NULL AND NOT refresh_paused) AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=j.source_id AND rs.generation=j.refresh_generation AND rs.status='active'));
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) SELECT j.id,src.owner_id,CASE WHEN (p_input->>'cancelled')::BOOLEAN THEN 'source.sync_cancelled' ELSE 'source.sync_failed' END,src.id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,j.id FROM sources src WHERE src.id=j.source_id ON CONFLICT(id) DO NOTHING;
  END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_refresh_valid_v1(r source_refresh_schedules,p_now BIGINT) RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT r.status='active' AND EXISTS(SELECT 1 FROM sources src JOIN members m ON m.id=src.owner_id WHERE src.id=r.source_id AND src.owner_id=r.owner_id AND src.kind='subscription_url' AND src.status='active' AND src.deleted_at IS NULL AND NOT src.refresh_paused AND m.status='active' AND m.source_refresh_epoch=r.owner_epoch)
 AND (r.delegate_key_id IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=r.delegate_key_id AND k.member_id=r.owner_id AND k.token_hash=r.delegate_key_hash AND k.revoked_at IS NULL AND k.expires_at>p_now));
$fn$;

CREATE OR REPLACE FUNCTION source_refresh_revoke_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_TABLE_NAME='members' THEN
  IF OLD.status='active' AND NEW.status<>'active' THEN UPDATE source_refresh_schedules SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason='owner_inactive',updated_at=floor(extract(epoch FROM clock_timestamp()))::BIGINT WHERE owner_id=NEW.id AND status='active';END IF;
 ELSE
  UPDATE source_refresh_schedules rs SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason='delegation_invalid',updated_at=floor(extract(epoch FROM clock_timestamp()))::BIGINT WHERE rs.delegate_key_id=NEW.id AND rs.status='active' AND (NEW.revoked_at IS NOT NULL OR NEW.expires_at<=extract(epoch FROM clock_timestamp()) OR rs.delegate_key_hash<>NEW.token_hash);
 END IF;RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION source_refresh_v1(p_action TEXT,p_input JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_limit INTEGER:=COALESCE((p_input->>'limit')::INTEGER,10);r source_refresh_schedules%ROWTYPE;src sources%ROWTYPE;k api_keys%ROWTYPE;result JSONB;v_count INTEGER:=0;v_reason TEXT;authority JSONB;
BEGIN
 IF p_action='source_refresh_actor' THEN
  SELECT rs.* INTO r FROM source_refresh_schedules rs WHERE rs.source_id=p_input->>'source_id' AND rs.generation=(p_input->>'generation')::INTEGER;
  SELECT * INTO src FROM sources WHERE id=r.source_id;
  authority:=jsonb_build_object('kind','source_refresh','source_id',r.source_id,'owner_id',r.owner_id,'generation',r.generation,'owner_epoch',r.owner_epoch,'revision',src.revision);
  result:=jsonb_build_object('kind','source_refresh','id',r.owner_id,'authority',authority);
  IF NOT EXISTS(SELECT 1 FROM source_actor_v1(result,v_now,'sources:write',r.source_id)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r.delegate_key_id IS NOT NULL THEN
   SELECT * INTO k FROM api_keys WHERE id=r.delegate_key_id;
   result:=result||jsonb_build_object('key',jsonb_build_object('key_id',k.id,'hash',k.token_hash));
  END IF;
 ELSIF p_action='source_refresh_dispatch' THEN
  IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR r IN SELECT rs.* FROM source_refresh_schedules rs WHERE rs.next_run_at<=v_now AND source_refresh_valid_v1(rs,v_now) ORDER BY rs.next_run_at,rs.source_id LIMIT v_limit FOR UPDATE SKIP LOCKED LOOP
   IF EXISTS(SELECT 1 FROM source_sync_jobs WHERE source_id=r.source_id AND state IN('queued','running')) THEN CONTINUE;END IF;
   SELECT * INTO src FROM sources WHERE id=r.source_id;
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,refresh_generation,created_at) VALUES(gen_random_uuid()::TEXT,r.source_id,src.revision,'queued',r.generation,v_now);
   UPDATE source_refresh_schedules SET last_attempt_at=v_now,updated_at=v_now WHERE source_id=r.source_id;
   v_count:=v_count+1;
  END LOOP;
  result:=jsonb_build_object('queued',v_count);
 ELSIF p_action='source_refresh_invalidate' THEN
  IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR r IN SELECT rs.* FROM source_refresh_schedules rs WHERE rs.status='active' AND (
    NOT EXISTS(SELECT 1 FROM sources x JOIN members m ON m.id=x.owner_id WHERE x.id=rs.source_id AND x.owner_id=rs.owner_id AND x.kind='subscription_url' AND x.deleted_at IS NULL AND m.status='active' AND m.source_refresh_epoch=rs.owner_epoch)
    OR (rs.delegate_key_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM api_keys ak WHERE ak.id=rs.delegate_key_id AND ak.member_id=rs.owner_id AND ak.token_hash=rs.delegate_key_hash AND ak.revoked_at IS NULL AND ak.expires_at>v_now)))
    ORDER BY rs.source_id LIMIT v_limit FOR UPDATE SKIP LOCKED LOOP
   SELECT * INTO src FROM sources WHERE id=r.source_id;
   v_reason:=CASE WHEN src.id IS NULL OR src.owner_id<>r.owner_id OR src.kind<>'subscription_url' OR src.deleted_at IS NOT NULL THEN 'source_unavailable' WHEN NOT EXISTS(SELECT 1 FROM members WHERE id=r.owner_id AND status='active' AND source_refresh_epoch=r.owner_epoch) THEN 'owner_inactive' ELSE 'delegation_invalid' END;
   UPDATE source_refresh_schedules SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason=v_reason,updated_at=v_now WHERE source_id=r.source_id;
   v_count:=v_count+1;
  END LOOP;
  result:=jsonb_build_object('invalidated',v_count);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_distribution_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; actor members%ROWTYPE; g source_limit_groups%ROWTYPE; other source_limit_groups%ROWTYPE;
 expected JSONB; policy JSONB:=p_input->'policy'; v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_sources JSONB; v_graph JSONB; v_effective JSONB; v_count BIGINT; result JSONB;
BEGIN
 IF p_action NOT IN('distribution_group','distribution_status','distribution_assert','distribution_set','distribution_merge','distribution_graph') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='distribution_graph' THEN
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_input->'roots') root WHERE NOT EXISTS(SELECT 1 FROM source_limit_groups lg WHERE lg.id=root AND lg.owner_id=actor.id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  WITH RECURSIVE reachable(root,id) AS (
   SELECT value,value FROM jsonb_array_elements_text(p_input->'roots') UNION SELECT r.root,b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key
  ) SELECT COALESCE(jsonb_agg(to_jsonb(item)),'[]'::JSONB) INTO result FROM (SELECT r.root,lg.id,lg.owner_id,lg.enabled=1 AS enabled,lg.max_unique_ips,lg.window_seconds,lg.revision FROM reachable r JOIN source_limit_groups lg ON lg.id=r.id ORDER BY r.root,lg.id LIMIT 10001) item;
  IF jsonb_array_length(result)>10000 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('rows',result,'revision',(SELECT revision FROM source_distribution_state WHERE id=1),'ready',NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2))));
 END IF;
 IF p_action='distribution_group' THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated','sources',p_input->>'source_id')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id JOIN sources s ON s.id=b.source_id WHERE b.source_id=p_input->>'source_id' AND s.owner_id=actor.id AND s.deleted_at IS NULL;
  RETURN jsonb_build_object('data',CASE WHEN g.id IS NULL THEN NULL ELSE to_jsonb(g)||jsonb_build_object('enabled',g.enabled=1) END);
 END IF;
 -- Lock linked groups in order before checking current ownership and bindings.
 PERFORM 1 FROM source_limit_groups WHERE id IN(p_input->'group'->>'id',p_input->'target'->>'id') ORDER BY id FOR UPDATE;
 SELECT * INTO g FROM source_limit_groups WHERE id=p_input->'group'->>'id' AND owner_id=actor.id;
 IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='distribution_merge' THEN
  SELECT * INTO other FROM source_limit_groups WHERE id=p_input->'target'->>'id' AND owner_id=actor.id;
  IF other.id IS NULL OR other.revision IS DISTINCT FROM (p_input->'target'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='distribution_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
 IF p_action='distribution_status' THEN
  WITH RECURSIVE reachable(id) AS (
   SELECT g.id UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key
  ) SELECT jsonb_agg(to_jsonb(row)) INTO v_graph FROM (SELECT lg.* FROM reachable r JOIN source_limit_groups lg ON lg.id=r.id ORDER BY lg.id LIMIT 201) row;
  IF jsonb_array_length(v_graph)>200 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  -- A proposed policy is observational and never persists an IP or policy change.
  IF policy IS NOT NULL AND policy<>'null'::JSONB THEN
   SELECT jsonb_agg(CASE WHEN e->>'id'=g.id THEN e||jsonb_build_object('enabled',CASE WHEN (policy->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,'max_unique_ips',policy->'max_unique_ips','window_seconds',policy->'window_seconds') ELSE e END) INTO v_graph FROM jsonb_array_elements(v_graph) e;
  END IF;
  SELECT jsonb_build_object('enabled',bool_or((e->>'enabled')::INTEGER=1),'max_unique_ips',COALESCE(min((e->>'max_unique_ips')::INTEGER) FILTER(WHERE (e->>'enabled')::INTEGER=1),min((e->>'max_unique_ips')::INTEGER)),'window_seconds',max((e->>'window_seconds')::INTEGER)) INTO v_effective FROM jsonb_array_elements(v_graph) e;
  SELECT COUNT(DISTINCT ip_key) INTO v_count FROM source_ip_issues WHERE group_id IN(SELECT e->>'id' FROM jsonb_array_elements(v_graph) e) AND last_issued_at>v_now-(v_effective->>'window_seconds')::INTEGER;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY s.id),'[]'::JSONB) INTO v_sources FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE b.group_id=g.id;
  result:=(to_jsonb(g)-'owner_id')||jsonb_build_object('enabled',g.enabled=1)||COALESCE(NULLIF(policy,'null'::JSONB),'{}'::JSONB)||jsonb_build_object('sources',v_sources,'effective_policy',v_effective,'active_ip_count',v_count,'index_ready',NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2)));
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='distribution_set' THEN
  UPDATE source_limit_groups SET enabled=CASE WHEN (policy->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(policy->>'max_unique_ips')::INTEGER,window_seconds=(policy->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 ELSE
  IF g.id=other.id THEN RETURN jsonb_build_object('data',NULL);END IF;
  INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT other.id,ip_key,last_issued_at FROM source_ip_issues WHERE group_id=g.id ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=GREATEST(source_ip_issues.last_issued_at,excluded.last_issued_at);
  UPDATE source_limit_bindings SET group_id=other.id WHERE group_id=g.id;
  UPDATE source_limit_identities SET group_id=other.id WHERE group_id=g.id;
  UPDATE source_limit_groups SET enabled=GREATEST(g.enabled,other.enabled),max_unique_ips=CASE WHEN g.enabled=1 AND other.enabled=1 THEN LEAST(g.max_unique_ips,other.max_unique_ips) WHEN g.enabled=1 THEN g.max_unique_ips ELSE other.max_unique_ips END,window_seconds=GREATEST(g.window_seconds,other.window_seconds),revision=revision+1 WHERE id=other.id;
  DELETE FROM source_ip_issues WHERE group_id=g.id;
  DELETE FROM source_limit_groups WHERE id=g.id;
  UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='distribution_set' THEN 'source.distribution_updated' ELSE 'source.distribution_merged' END,COALESCE(other.id,g.id),to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_sharing_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; actor members%ROWTYPE; src sources%ROWTYPE; v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_id TEXT:=p_input->>'id'; proposal JSONB:=p_input->'proposal'; snapshot JSONB:=p_input->'snapshot'; audience JSONB; item JSONB; g source_limit_groups%ROWTYPE;
BEGIN
 IF p_action NOT IN('sharing_inspect','sharing_save','sharing_policy_assert') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:share','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO src FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF src.kind='managed' AND (p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action='sharing_inspect' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('id',src.id,'revision',src.revision,'kind',src.kind,'status',src.status,'distribution_paused',CASE WHEN src.distribution_paused THEN 1 ELSE 0 END,'sharing',src.sharing::TEXT,'audience_state',source_sharing_state_v1(v_id,proposal->'sharing')::TEXT));
 END IF;
 IF p_action='sharing_save' THEN
  audience:=source_sharing_state_v1(v_id,proposal->'sharing');
  IF src.revision IS DISTINCT FROM (snapshot->>'revision')::INTEGER OR audience IS DISTINCT FROM (snapshot->>'audience_state')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:policy','sources',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id WHERE b.source_id=v_id AND lg.id=p_input->'group'->>'id' AND lg.owner_id=actor.id FOR UPDATE OF lg;
  IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='sharing_policy_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF NOT EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=(p_input->>'account_revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_input->'account_groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM source_limit_groups WHERE id=item->>'id' AND owner_id=item->>'owner_id' AND revision=(item->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  UPDATE source_limit_groups SET enabled=CASE WHEN (proposal->'distribution'->'policy'->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(proposal->'distribution'->'policy'->>'max_unique_ips')::INTEGER,window_seconds=(proposal->'distribution'->'policy'->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 END IF;
 UPDATE sources SET visibility=proposal->'sharing'->>'visibility',sharing=proposal->'sharing',revision=revision+1 WHERE id=v_id;
 DELETE FROM source_group_grants WHERE source_id=v_id;
 FOR item IN SELECT value FROM jsonb_array_elements(proposal->'sharing'->'groups') LOOP
  INSERT INTO source_group_grants SELECT v_id,item->>'id',value FROM jsonb_array_elements_text(item->'member_ids');
 END LOOP;
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sharing_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;v_id TEXT:=p_input->>'id';v_action TEXT:=p_input->>'action';snapshot JSONB;own JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='source_lifecycle' OR COALESCE((p_input->>'writing')::BOOLEAN,FALSE) THEN 'sources:write' ELSE 'sources:read' END,'sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO s FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 snapshot:=source_impact_v1(v_id,p_input->>'node_id');
 IF p_action='source_impact' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO own FROM(SELECT sub.id,sub.name,sub.status FROM subscriptions sub WHERE sub.owner_id=actor.id AND EXISTS(SELECT 1 FROM jsonb_array_elements((snapshot->>'dependencies')::JSONB) d WHERE d->>'id'=sub.id) ORDER BY sub.id LIMIT 50)t;
  RETURN jsonb_build_object('data',jsonb_build_object('snapshot',snapshot,'own',own));
 END IF;
 IF p_action<>'source_lifecycle' OR v_action NOT IN('pause_refresh','resume_refresh','pause_distribution','resume_distribution','archive','restore','delete') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF s.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR snapshot IS DISTINCT FROM p_input->'snapshot' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF v_action IN('pause_refresh','resume_refresh') AND s.kind<>'subscription_url' THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
 UPDATE sources SET refresh_paused=CASE v_action WHEN 'pause_refresh' THEN TRUE WHEN 'resume_refresh' THEN FALSE ELSE refresh_paused END,distribution_paused=CASE v_action WHEN 'pause_distribution' THEN TRUE WHEN 'resume_distribution' THEN FALSE ELSE distribution_paused END,status=CASE v_action WHEN 'archive' THEN 'archived' WHEN 'restore' THEN 'active' ELSE status END,deleted_at=CASE WHEN v_action='delete' THEN v_time ELSE deleted_at END,revision=revision+1 WHERE id=v_id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,s.owner_id,'source.sync_cancelled',v_id,v_time,j.id FROM source_sync_jobs j WHERE j.source_id=v_id AND j.state IN('queued','running') ON CONFLICT(id) DO NOTHING;
 UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_state_changed',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_id AND state IN('queued','running');
 IF v_action NOT IN('pause_distribution','resume_distribution') THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.'||v_action,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN IF SQLERRM IN('source_quarantined','source_governance_review_required') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_usage_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;target JSONB;targets JSONB;members_json JSONB;summary JSONB;budget JSONB;graph JSONB;effective JSONB;items JSONB:='[]';page JSONB;v_group TEXT;v_count BIGINT;ready BOOLEAN;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_usage_list','source_usage_summaries') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sharing:usage:read');IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 targets:=CASE WHEN p_action='source_usage_list' THEN jsonb_build_array(jsonb_build_object('id',p_input->>'id')) ELSE p_input->'sources' END;
 IF jsonb_array_length(targets) NOT BETWEEN 1 AND 50 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 FOR target IN SELECT value FROM jsonb_array_elements(targets) LOOP
  SELECT * INTO s FROM sources WHERE id=target->>'id' AND owner_id=actor.id AND deleted_at IS NULL AND (p_action='source_usage_list' OR revision=(target->>'revision')::INTEGER) FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='source_usage_list' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  SELECT COALESCE(jsonb_agg(m),'[]'::JSONB) INTO members_json FROM source_usage_members_v1(s.id) m;
  SELECT jsonb_build_object('source_kind',s.kind,'source_revision',s.revision,'visibility',s.visibility,'source_status',s.status,'distribution_paused',s.distribution_paused,'node_count',CASE WHEN s.kind='managed' THEN (SELECT count(*) FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=s.id AND n.archived_at IS NULL AND n.paused=0) ELSE (SELECT jsonb_array_length(safe_nodes) FROM source_snapshots WHERE id=s.snapshot_id AND source_id=s.id) END,'last_distributed_at',max((m->>'last_distributed_at')::BIGINT),'total_members',count(*),'bound_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0),'distributed_members',count(*) FILTER(WHERE (m->>'distribution_count')::BIGINT>0),'bound_never_distributed_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0 AND (m->>'distribution_count')::BIGINT=0),'active_subscriptions',COALESCE(sum((m->>'active_subscriptions')::BIGINT),0),'paused_subscriptions',COALESCE(sum((m->>'paused_subscriptions')::BIGINT),0)) INTO summary FROM jsonb_array_elements(members_json) m;
  budget:=NULL;
  IF s.kind<>'managed' THEN
  SELECT g.id INTO v_group FROM source_limit_bindings b JOIN source_limit_groups g ON g.id=b.group_id WHERE b.source_id=s.id AND g.owner_id=actor.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  WITH RECURSIVE reachable(id) AS(SELECT v_group UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key)
  SELECT jsonb_agg(to_jsonb(t)) INTO graph FROM(SELECT g.* FROM reachable r JOIN source_limit_groups g ON g.id=r.id ORDER BY g.id LIMIT 10001)t;
  IF jsonb_array_length(graph)>10000 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  SELECT jsonb_build_object('enabled',bool_or((g->>'enabled')::INTEGER=1),'max_unique_ips',COALESCE(min((g->>'max_unique_ips')::INTEGER) FILTER(WHERE (g->>'enabled')::INTEGER=1),min((g->>'max_unique_ips')::INTEGER)),'window_seconds',max((g->>'window_seconds')::INTEGER)) INTO effective FROM jsonb_array_elements(graph) g;
  SELECT count(DISTINCT ip_key) INTO v_count FROM source_ip_issues WHERE group_id IN(SELECT g->>'id' FROM jsonb_array_elements(graph) g) AND last_issued_at>v_now-(effective->>'window_seconds')::INTEGER;
  ready:=NOT EXISTS(SELECT 1 FROM sources src LEFT JOIN source_limit_index i ON i.source_id=src.id WHERE src.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>src.snapshot_id OR i.identity_version<>2));
  budget:=effective||jsonb_build_object('observed_at',v_now,'active_ip_count',v_count,'index_ready',ready,'capacity',CASE WHEN NOT ready THEN 'index_pending' WHEN NOT (effective->>'enabled')::BOOLEAN THEN 'unlimited' WHEN v_count>=(effective->>'max_unique_ips')::INTEGER THEN 'full' ELSE 'available' END,'window_start',v_now-(effective->>'window_seconds')::INTEGER);
  END IF;
  IF p_action='source_usage_list' THEN
   SELECT COALESCE(jsonb_agg(m ORDER BY m->>'member_id'),'[]'::JSONB) INTO page FROM(SELECT m FROM jsonb_array_elements(members_json) m WHERE m->>'member_id'>COALESCE(p_input->>'cursor','') ORDER BY m->>'member_id' LIMIT 51)t;
   RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'summary',summary,'budget',budget,'items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN page->49->>'member_id' END));
  END IF;
  items:=items||jsonb_build_array(jsonb_build_object('source_id',s.id,'summary',summary,'budget',budget));
 END LOOP;
 RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'items',items));
END $fn$;

CREATE OR REPLACE FUNCTION machine_management_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE;p JSONB:=p_input->'principal';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';v_revision INTEGER:=(p_input->>'revision')::INTEGER;v_action TEXT;v_kind TEXT;v_resource TEXT;result JSONB;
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
   SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN (r.resource_kind='machine' AND m.revision=1 AND m.enrollment_state='pending' OR r.resource_kind='machine_enrollment' AND m.enrollment_state='pending' AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>v_now) THEN 1 ELSE 0 END) INTO result FROM operation_receipts r LEFT JOIN machine_enrollments e ON r.resource_kind='machine_enrollment' AND e.id=r.resource_id JOIN machines m ON m.id=CASE WHEN r.resource_kind='machine' THEN r.resource_id ELSE e.machine_id END AND m.owner_id=actor.id WHERE r.id=v_id AND r.resource_kind IN('machine','machine_enrollment');
  END IF;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('machine_revoke','machine_issue_enrollment') THEN 'machines:enroll' ELSE 'machines:write' END,CASE WHEN p_action<>'machine_create' THEN 'machines' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='machine_create' THEN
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

CREATE OR REPLACE FUNCTION node_publish_v1(p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';d JSONB:=p_input->'data';actor members%ROWTYPE;m machines%ROWTYPE;v_node TEXT:=d->>'nodeId';v_previous BIGINT:=(d->>'previousRevision')::BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_created TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_desired JSONB:=COALESCE(d->'desired_members',d->'members');v_expected JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write','machines',d->>'machineId');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=d->>'machineId' AND owner_id=actor.id AND revision=(d->>'machineRevision')::BIGINT AND enrollment_state='paired' AND desired_revision<9007199254740991 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF (SELECT count(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL AND id<>v_node)>=100 OR EXISTS(SELECT 1 FROM node_instances n LEFT JOIN node_listeners l ON l.node_id=n.id WHERE n.machine_id=m.id AND n.archived_at IS NULL AND n.id<>v_node AND (l.node_id IS NULL OR (l.port<=COALESCE((d->>'portEnd')::INTEGER,(d->>'port')::INTEGER) AND COALESCE(l.port_end,l.port)>=(d->>'port')::INTEGER AND (l.address=p_input->>'address' OR l.wildcard=1 OR (p_input->>'wildcard')::INTEGER=1)))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF v_previous>0 AND NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.id=v_node AND n.machine_id=m.id AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id)=v_previous) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(v_desired) member_id WHERE NOT EXISTS(SELECT 1 FROM members WHERE id=member_id AND status='active')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF COALESCE((p_input->>'audienceDerived')::BOOLEAN,FALSE) THEN
  SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(v_desired);
  IF managed_node_audience_v1(v_node)<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF v_previous=0 THEN INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES(v_node,m.id,d->>'name',d->>'protocol',v_created);END IF;
 -- DNS allocation and address changes are part of this same publication transaction.
 PERFORM node_publication_dns_v1(p,d,v_created,p_input->'addresses');
 INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(v_node,m.id,v_previous+1,d->>'ciphertext',v_created);
 INSERT INTO node_version_members(node_id,revision,member_id) SELECT v_node,v_previous+1,value FROM jsonb_array_elements_text(d->'members');
 UPDATE node_config_versions SET sealed=1 WHERE node_id=v_node AND revision=v_previous+1;
 UPDATE node_instances SET name=d->>'name',protocol=d->>'protocol',sharing_managed=CASE WHEN COALESCE((p_input->>'audienceDerived')::BOOLEAN,FALSE) OR COALESCE((p_input->>'sharingManaged')::BOOLEAN,FALSE) THEN 1 ELSE sharing_managed END WHERE id=v_node;
 INSERT INTO node_connection_metadata(node_id,tls_required) VALUES(v_node,CASE WHEN COALESCE((d->>'tlsRequired')::BOOLEAN,d->>'protocol' NOT IN('shadowsocks','mieru')) THEN 1 ELSE 0 END) ON CONFLICT(node_id) DO UPDATE SET tls_required=excluded.tls_required;
 INSERT INTO node_listeners(node_id,machine_id,address,port,wildcard,port_end) VALUES(v_node,m.id,p_input->>'address',(d->>'port')::INTEGER,(p_input->>'wildcard')::INTEGER,COALESCE((d->>'portEnd')::INTEGER,(d->>'port')::INTEGER)) ON CONFLICT(node_id) DO UPDATE SET address=excluded.address,port=excluded.port,wildcard=excluded.wildcard,port_end=excluded.port_end;
 IF v_previous=0 THEN
  IF NOT EXISTS(SELECT 1 FROM machine_managed_sources WHERE machine_id=m.id) THEN
   INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES(m.id,m.owner_id,m.name,'managed','private','{"visibility":"private","groups":[],"excluded_member_ids":[]}','{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}',m.id,m.created_at);
  END IF;
  INSERT INTO machine_managed_sources(machine_id,source_id) VALUES(m.id,m.id) ON CONFLICT(machine_id) DO NOTHING;
  INSERT INTO source_managed_nodes(source_id,node_id) SELECT source_id,v_node FROM machine_managed_sources WHERE machine_id=m.id;
 END IF;
 UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=v_node);
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
 IF p_input->'receipt' IS NOT NULL AND p_input->'receipt'<>'null'::JSONB THEN
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'node' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_node THEN RAISE EXCEPTION 'Invalid node receipt' USING ERRCODE='23514';END IF;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','node',v_node,p_input->'receipt'->>'response_json',p_input->'receipt'->>'response_sealed',(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.configuration_published',v_node,v_created,p_request_id);
 RETURN jsonb_build_object('data',jsonb_build_object('node_id',v_node,'revision',v_previous+1,'machine_revision',m.revision+1));
END $fn$;

CREATE OR REPLACE FUNCTION node_access_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_machine machines%ROWTYPE;result JSONB;v_nodes JSONB;
BEGIN
 IF p_action='node_clean_receipts' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='node' AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at,id LIMIT (p_input->>'limit')::INTEGER);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='node' AND created_at<v_now-604800 ORDER BY created_at,id LIMIT (p_input->>'limit')::INTEGER);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='node_receipt' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN m.enrollment_state='paired' AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id)=1 AND EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=n.id AND revision=1 AND sealed=1) AND NOT EXISTS(SELECT 1 FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=1 AND member.status<>'active') THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN node_instances n ON n.id=r.resource_id JOIN machines m ON m.id=n.machine_id AND m.owner_id=actor.id WHERE r.id=p_input->>'id' AND r.resource_kind='node';
  RETURN jsonb_build_object('data',result);
 ELSIF p_action<>'node_list' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated','machines',p_input->>'machine_id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO v_machine FROM machines WHERE id=p_input->>'machine_id' AND owner_id=actor.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO v_nodes FROM(
 SELECT n.id AS node_id,n.name,n.paused,n.archived_at,v.revision,v.config_ciphertext,
 (SELECT jsonb_build_object('name',dns.name,'state',dns.state)::TEXT FROM site_node_dns dns WHERE dns.node_id=n.id) AS site_dns,
 (SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids,
 (SELECT COALESCE(jsonb_agg(g.member_id ORDER BY g.member_id),'[]'::JSONB)::TEXT FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND member.status<>'active') AS inactive_member_ids
 FROM node_instances n LEFT JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE n.machine_id=v_machine.id AND CASE WHEN p_input->'filter'->>'nodeId' IS NOT NULL THEN n.id=p_input->'filter'->>'nodeId' ELSE (n.archived_at IS NOT NULL)=(COALESCE(p_input->'filter'->>'status','')='archived') AND n.id>COALESCE(p_input->'filter'->>'cursor','') END ORDER BY n.id LIMIT 101
 )row;
 RETURN jsonb_build_object('data',jsonb_build_object('machine',jsonb_build_object('id',v_machine.id,'revision',v_machine.revision,'desired_revision',v_machine.desired_revision),'nodes',v_nodes));
END $fn$;

CREATE OR REPLACE FUNCTION machine_directory_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_observed TEXT:=p_input->>'observed';v_stale TEXT:=p_input->>'stale';result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.id),'[]'::JSONB) INTO result FROM(
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat::TEXT AS heartbeat,m.created_at,m.record,
 (SELECT jsonb_build_object('current',count(*) FILTER(WHERE archived_at IS NULL),'paused',count(*) FILTER(WHERE archived_at IS NULL AND paused=1),'archived',count(archived_at)) FROM node_instances WHERE machine_id=m.id) AS node_counts,
 (SELECT jsonb_build_object('boot_id',payload::JSONB->'boot_id','sequence',payload::JSONB->'sequence','applied_revision',payload::JSONB->'applied_revision','sampled_at',payload::JSONB->'sampled_at')::TEXT FROM machine_presence_runtime WHERE machine_id=m.id) AS summary_snapshot,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('paused',n.paused,'tls_required',COALESCE(metadata.tls_required,CASE WHEN n.protocol='shadowsocks' THEN 0 WHEN n.protocol IN('http','socks') THEN NULL ELSE 1 END),'revision',(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1),'reported_revision',observation.value->'revision','certificate',observation.value->'certificate')),'[]'::JSONB)::TEXT FROM node_instances n LEFT JOIN node_connection_metadata metadata ON metadata.node_id=n.id LEFT JOIN machine_presence_runtime presence ON presence.machine_id=n.machine_id LEFT JOIN LATERAL jsonb_array_elements(presence.payload::JSONB->'nodes') observation ON observation.value->>'node_id'=n.id WHERE n.machine_id=m.id AND n.archived_at IS NULL) AS summary_nodes
 FROM machine_runtime m WHERE m.owner_id=actor.id
 AND CASE WHEN p_input->>'id' IS NOT NULL THEN m.id=p_input->>'id' ELSE m.id>COALESCE(p_input->>'cursor','') END
 AND strpos(lower(m.name),lower(COALESCE(p_input->'filters'->>'q','')))>0
 AND (COALESCE(p_input->'filters'->>'connection','all')='all' OR CASE WHEN m.enrollment_state<>'paired' THEN m.enrollment_state WHEN m.last_received_at IS NULL OR m.last_received_at>v_observed THEN 'unknown' WHEN m.last_received_at<v_stale THEN 'stale' ELSE 'connected' END=p_input->'filters'->>'connection')

 ORDER BY m.id LIMIT 51
 )row;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION node_dns_state_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_node TEXT:=p_input->>'node_id';v_revision BIGINT;v_expectation BIGINT;result JSONB;v_write BOOLEAN:=p_action IN('node_dns_expectation_save','node_dns_receipt');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN v_write THEN 'machines:write' ELSE 'machines:read' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='node_dns_receipt' THEN
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN n.archived_at IS NULL THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN node_instances n ON n.id=r.resource_id JOIN machines m ON m.id=n.machine_id AND m.owner_id=actor.id WHERE r.id=p_input->>'id' AND r.resource_kind='node';
  RETURN jsonb_build_object('data',result);
 END IF;
 PERFORM m.id FROM machines m JOIN node_instances n ON n.machine_id=m.id WHERE m.id=p_input->>'machine_id' AND n.id=v_node AND m.owner_id=actor.id AND n.archived_at IS NULL FOR UPDATE OF m,n;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action IN('node_dns_expectation_save','node_dns_observation_save') THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT max(revision) INTO v_revision FROM node_config_versions WHERE node_id=v_node AND sealed=1;
 SELECT COALESCE((SELECT revision FROM node_dns_expectations WHERE node_id=v_node),1) INTO v_expectation;
 IF p_action='node_dns_state' THEN
  SELECT jsonb_build_object('revision',v_expectation,'bound_revision',e.node_revision,'node_revision',v_revision,'ipv4',COALESCE(e.ipv4,'[]')::JSONB,'ipv6',COALESCE(e.ipv6,'[]')::JSONB,'observation',d.observation::JSONB) INTO result FROM node_instances n LEFT JOIN node_dns_expectations e ON e.node_id=n.id LEFT JOIN node_dns_observations d ON d.node_id=n.id WHERE n.id=v_node;
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='node_dns_observation_save' THEN
  IF v_revision IS DISTINCT FROM (p_input->'observation'->>'node_revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_dns_observations(node_id,machine_id,node_revision,started_at,observation) VALUES(v_node,p_input->>'machine_id',v_revision,p_input->>'started_at',(p_input->'observation')::TEXT) ON CONFLICT(node_id) DO UPDATE SET machine_id=excluded.machine_id,node_revision=excluded.node_revision,started_at=excluded.started_at,observation=excluded.observation WHERE excluded.node_revision>node_dns_observations.node_revision OR excluded.started_at>node_dns_observations.started_at;
 ELSIF p_action='node_dns_expectation_save' THEN
  IF v_revision IS DISTINCT FROM (p_input->'input'->>'node_revision')::BIGINT OR v_expectation IS DISTINCT FROM (p_input->>'revision')::BIGINT OR v_expectation>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(v_node,v_expectation+1,v_revision,(p_input->'input'->'ipv4')::TEXT,(p_input->'input'->'ipv6')::TEXT) ON CONFLICT(node_id) DO UPDATE SET revision=excluded.revision,node_revision=excluded.node_revision,ipv4=excluded.ipv4,ipv6=excluded.ipv6;
  IF p_input->'receipt' IS NOT NULL AND p_input->'receipt'<>'null'::JSONB THEN
   IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'node' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_node THEN RAISE EXCEPTION 'Invalid node receipt' USING ERRCODE='23514';END IF;
   INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','node',v_node,p_input->'receipt'->>'response_json',p_input->'receipt'->>'response_sealed',(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.dns_expectation.updated',v_node,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
 ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_resource_authorized_v1(c certificate_tasks) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.id=c.node_id AND n.machine_id=m.id JOIN dns_connections d ON d.id=c.connection_id JOIN members owner ON owner.id=c.owner_id WHERE m.id=c.machine_id AND owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id
 AND (d.site_node_id IS NULL OR (d.site_node_id=c.node_id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.binding_id=d.id AND sd.name=c.server_name)))
 AND d.status='active' AND d.revision=c.connection_revision AND d.names::JSONB ? c.server_name
 AND (c.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=c.creator_key_hash AND k.member_id=c.owner_id AND k.revoked_at IS NULL AND k.expires_at>extract(epoch FROM clock_timestamp()))));
$fn$;

CREATE OR REPLACE FUNCTION certificate_actor_access_v1(p JSONB,c certificate_tasks,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p->>'kind'='certificate_workflow' THEN
  RETURN c.owner_id=p->>'owner_id' AND c.id=p->>'request_id' AND EXISTS(SELECT 1 FROM certificate_workflows w WHERE w.request_id=c.id AND w.stage=p->>'stage' AND w.revision=(p->>'revision')::BIGINT AND w.lease_token=p->>'lease_token' AND w.lease_until>v_now AND c.state<>'cancelled' AND CASE WHEN COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN w.cleanup_until>v_now AND w.state='cancel_requested' AND w.stage='cleanup' AND c.completed_at IS NULL AND certificate_resource_authorized_v1(c) ELSE w.deadline>v_now AND w.state='active' AND certificate_task_live_v1(c) END);
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:read','machines',c.machine_id);
 IF NOT FOUND OR actor.id<>c.owner_id THEN RETURN FALSE;END IF;
 RETURN EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_tasks_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';v_machine TEXT:=p_input->>'machine';v_node TEXT:=p_input->>'node';v_count INTEGER;result JSONB;v_intent JSONB:=p_input->'input';v_hash TEXT:=p_input->>'hash';
BEGIN
 IF p_action IN('certificate_agent_pending','certificate_agent_intent','certificate_agent_attach','certificate_agent_issued','certificate_agent_received') THEN
  SELECT a.machine_id INTO v_machine FROM machine_credentials a JOIN machines m ON m.id=a.machine_id JOIN members owner ON owner.id=m.owner_id WHERE a.token_hash=v_hash AND a.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active' AND (v_machine IS NULL OR a.machine_id=v_machine) FOR SHARE OF a,m,owner;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
  IF p_action='certificate_agent_pending' THEN
   SELECT COALESCE(jsonb_agg(row ORDER BY row->>'request_id'),'[]'::JSONB) INTO result FROM(SELECT jsonb_build_object('request_id',t.id,'machine_id',t.machine_id,'node_id',t.node_id,'node_revision',t.node_revision,'server_name',t.server_name) AS row FROM certificate_tasks t WHERE t.machine_id=v_machine AND t.state='awaiting_csr' AND certificate_task_live_v1(t) ORDER BY t.id LIMIT 101)q;
   RETURN jsonb_build_object('data',jsonb_build_object('machine_id',v_machine,'items',result));
  ELSIF p_action='certificate_agent_issued' THEN
   SELECT COALESCE(jsonb_agg(row ORDER BY row->>'request_id'),'[]'::JSONB) INTO result FROM(SELECT jsonb_build_object('request_id',t.id,'machine_id',t.machine_id,'node_id',t.node_id,'node_revision',t.node_revision,'server_name',t.server_name,'csr_sha256',t.csr_sha256)||CASE WHEN v_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('receipt_json',i.receipt_json) END AS row FROM certificate_tasks t JOIN certificate_issuance_operations i ON i.request_id=t.id WHERE t.machine_id=v_machine AND t.state='csr_ready' AND i.state='issued' AND certificate_task_live_v1(t) AND (v_id IS NULL OR t.id=v_id) ORDER BY t.id LIMIT 101)q;
   RETURN jsonb_build_object('data',result);
  END IF;
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND certificate_task_live_v1(t) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='certificate_agent_intent' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  IF p_action='certificate_agent_intent' THEN
   IF c.state NOT IN('awaiting_csr','csr_ready') THEN RETURN jsonb_build_object('error','not_found');END IF;
   RETURN jsonb_build_object('data',jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'server_name',c.server_name));
  ELSIF p_action='certificate_agent_attach' THEN
   IF c.machine_id IS DISTINCT FROM v_intent->>'machine_id' OR c.node_id IS DISTINCT FROM v_intent->>'node_id' OR c.node_revision IS DISTINCT FROM (v_intent->>'node_revision')::BIGINT OR c.server_name IS DISTINCT FROM v_intent->>'server_name' OR NOT(c.state='awaiting_csr' OR (c.state='csr_ready' AND c.csr_sha256=p_input->'csr'->>'csr_sha256' AND c.csr_pem=p_input->'csr'->>'csr_pem')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_tasks SET csr_pem=p_input->'csr'->>'csr_pem',csr_sha256=p_input->'csr'->>'csr_sha256',revision=revision+CASE WHEN state='awaiting_csr' THEN 1 ELSE 0 END,updated_at=CASE WHEN state='awaiting_csr' THEN v_now ELSE updated_at END,state='csr_ready' WHERE id=c.id;
  ELSIF p_action='certificate_agent_received' THEN
   IF c.state<>'csr_ready' OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=c.id AND i.state='issued' AND i.receipt_json::JSONB->'certificate'->>'csr_sha256'=p_input->'input'->>'csr_sha256' AND i.receipt_json::JSONB->'certificate'->>'fingerprint_sha256'=p_input->'input'->>'fingerprint_sha256') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   INSERT INTO certificate_receipts(request_id,csr_sha256,fingerprint_sha256,received_at) VALUES(c.id,p_input->'input'->>'csr_sha256',p_input->'input'->>'fingerprint_sha256',v_now) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id;
  END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='certificate_task_create' THEN
  IF p->>'kind' NOT IN('session','key') OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:write','machines',v_intent->>'machine_id')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at)
  SELECT v_intent->>'request_id',p->>'id',m.id,n.id,(v_intent->>'node_revision')::BIGINT,d.id,d.revision,v_intent->>'server_name',COALESCE(v_intent->>'environment','staging'),CASE WHEN p->>'kind'='key' THEN p->>'hash' END,'awaiting_csr',1,v_now,v_now+3600,v_now
  FROM machines m JOIN node_instances n ON n.machine_id=m.id JOIN dns_connections d ON d.owner_id=m.owner_id
  WHERE m.id=v_intent->>'machine_id' AND n.id=v_intent->>'node_id' AND m.owner_id=p->>'id' AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
  AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(v_intent->>'node_revision')::BIGINT
  AND (d.site_node_id IS NULL OR (d.site_node_id=n.id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=n.id AND sd.binding_id=d.id AND sd.name=v_intent->>'server_name' AND sd.state='configured'))) AND d.id=v_intent->>'connection_id' AND d.revision=(v_intent->>'connection_revision')::BIGINT AND d.status='active' AND d.names::JSONB ? (v_intent->>'server_name')
 
  ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE certificate_tasks.owner_id=excluded.owner_id AND certificate_tasks.machine_id=excluded.machine_id AND certificate_tasks.node_id=excluded.node_id AND certificate_tasks.node_revision=excluded.node_revision AND certificate_tasks.connection_id=excluded.connection_id AND certificate_tasks.connection_revision=excluded.connection_revision AND certificate_tasks.server_name=excluded.server_name AND certificate_tasks.environment=excluded.environment AND certificate_tasks.creator_key_hash IS NOT DISTINCT FROM excluded.creator_key_hash AND certificate_tasks.state<>'cancelled' AND certificate_tasks.expires_at>v_now;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT * INTO c FROM certificate_tasks WHERE id=v_intent->>'request_id';
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_requested',c.node_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',certificate_task_public_v1(c));
 ELSIF p_action='certificate_task_latest' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,FALSE) ORDER BY (t.state<>'cancelled') DESC,t.created_at DESC,t.id DESC LIMIT 1;
  RETURN jsonb_build_object('data',jsonb_build_object('task',CASE WHEN FOUND THEN certificate_task_public_v1(c) END));
 ELSIF p_action='certificate_task_read' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,COALESCE((p_input->>'write')::BOOLEAN,FALSE));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',certificate_task_public_v1(c));
 ELSIF p_action='certificate_task_cancel' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,TRUE) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF NOT ((c.revision=(p_input->>'revision')::BIGINT AND c.state IN('awaiting_csr','csr_ready')) OR (c.revision=(p_input->>'revision')::BIGINT+1 AND c.state='cancelled')) OR NOT(NOT EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=c.id AND o.state<>'prepared') OR EXISTS(SELECT 1 FROM certificate_orders o JOIN certificate_challenge_operations h ON h.request_id=o.request_id JOIN certificate_txt_operations x ON x.request_id=o.request_id WHERE o.request_id=c.id AND o.state='order_known' AND h.state='authorization_failed' AND h.failure_receipt_json IS NOT NULL AND x.state IN('cleaned','not_required') AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=o.request_id))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE certificate_tasks SET revision=revision+CASE WHEN state='cancelled' THEN 0 ELSE 1 END,updated_at=CASE WHEN state='cancelled' THEN updated_at ELSE v_now END,state='cancelled' WHERE id=c.id;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_cancelled',c.node_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',NULL);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $fn$;

CREATE OR REPLACE FUNCTION site_certificate_dispatch_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));row RECORD;b JSONB:=p_input->'binding';cfg JSONB:=p_input->'config';
BEGIN
 IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 FOR row IN SELECT sd.binding_id,sd.creator_kind,sd.creator_key_hash,sd.name,m.id AS machine_id,m.owner_id,n.id AS node_id,d.revision AS connection_revision,(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS node_revision
 FROM site_node_dns sd JOIN node_instances n ON n.id=sd.node_id JOIN node_connection_metadata cm ON cm.node_id=n.id JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id JOIN dns_connections d ON d.id=sd.binding_id AND d.site_node_id=n.id
 WHERE sd.instance_id=cfg->>'instance' AND sd.zone_id=cfg->>'zone_id' AND sd.zone_name=cfg->>'zone_name' AND sd.state='configured' AND cm.tls_required=1 AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND u.status='active' AND d.owner_id=m.owner_id AND d.status='active'
 AND (sd.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=sd.creator_key_hash AND k.member_id=m.owner_id AND k.revoked_at IS NULL AND k.expires_at>v_now))
 AND NOT EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=n.id) ORDER BY sd.created_at,sd.node_id LIMIT (p_input->>'limit')::INTEGER FOR UPDATE OF sd,n,m,u,d
 LOOP
  INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at) VALUES(row.binding_id,row.owner_id,row.machine_id,row.node_id,row.node_revision,row.binding_id,row.connection_revision,row.name,p_input->>'environment',row.creator_key_hash,'awaiting_csr',1,v_now,v_now+3600,v_now) ON CONFLICT(id) DO NOTHING;
  INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,deadline,next_run_at,created_at,updated_at) SELECT c.id,row.creator_kind,b->>'issuer_origin',b->>'issuer_id',b->>'account_url',b->>'account_key_sha256',1,c.expires_at,v_now,v_now,v_now FROM certificate_tasks c WHERE c.id=row.binding_id AND c.state='awaiting_csr' AND c.completed_at IS NULL ON CONFLICT(request_id) DO NOTHING;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_deployment_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;result JSONB;v_write BOOLEAN:=COALESCE((p_input->>'write')::BOOLEAN,FALSE) OR p_action='certificate_deployment_select';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action='certificate_machine_observations' THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT jsonb_build_object('runtime',jsonb_build_object('enrollment_state',m.enrollment_state,'desired_revision',m.desired_revision,'last_received_at',m.last_received_at,'heartbeat',m.heartbeat::TEXT,'payload',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id)),
    'nodes',(SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) FROM (SELECT n.id AS node_id,n.name AS node_name,max(v.revision) AS revision FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 WHERE n.machine_id=m.id AND n.archived_at IS NULL GROUP BY n.id ORDER BY n.id LIMIT 100)row))
    INTO result FROM machine_runtime m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id';
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=p_input->>'request' AND t.machine_id=p_input->>'machine' AND t.node_id=p_input->>'node' AND certificate_actor_access_v1(p,t,v_write) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='certificate_deployment_select' THEN
  IF COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) OR c.state<>'csr_ready' OR NOT certificate_task_live_v1(c) OR NOT EXISTS(SELECT 1 FROM certificate_receipts WHERE request_id=c.id) OR EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=c.id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=c.machine_id AND revision=(p_input->>'revision')::BIGINT AND revision<9007199254740991 AND desired_revision<9007199254740991;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_deployments(request_id,machine_id,node_id,node_revision,desired_revision,created_at) SELECT c.id,c.machine_id,c.node_id,c.node_revision,m.desired_revision,v_now FROM machines m WHERE m.id=c.machine_id;
  INSERT INTO node_certificate_selections(node_id,request_id) VALUES(c.node_id,c.id) ON CONFLICT(node_id) DO UPDATE SET request_id=excluded.request_id,member_revision=NULL;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_selected',CASE WHEN p->>'kind'='certificate_workflow' THEN c.id ELSE c.node_id END,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN c.id END);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action<>'certificate_deployment_facts' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'received_at',r.received_at,'desired_revision',e.desired_revision,'created_at',e.created_at,'task_state',c.state,'authorization_current',certificate_task_live_v1(c) AND c.state<>'cancelled',
 'order_state',(SELECT state FROM certificate_orders WHERE request_id=c.id),'txt_state',(SELECT state FROM certificate_txt_operations WHERE request_id=c.id),'challenge_state',(SELECT state FROM certificate_challenge_operations WHERE request_id=c.id),'issuance_state',(SELECT state FROM certificate_issuance_operations WHERE request_id=c.id),'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256,
 'enrollment_state',m.enrollment_state,'heartbeat',m.heartbeat::TEXT,'last_received_at',m.last_received_at,'current_desired_revision',m.desired_revision,'presence',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id),'selected',COALESCE(s.request_id=c.id,FALSE),'effective_node_revision',CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END,'configuration_current',n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END)
 INTO result FROM machines base JOIN machine_runtime m ON m.id=base.id JOIN node_instances n ON n.id=c.node_id LEFT JOIN certificate_receipts r ON r.request_id=c.id LEFT JOIN certificate_deployments e ON e.request_id=c.id LEFT JOIN node_certificate_selections s ON s.node_id=c.node_id WHERE base.id=c.machine_id;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_renewal_key_revoked_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.token_hash IS DISTINCT FROM OLD.token_hash THEN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp())) WHERE state='active' AND creator_key_hash=NEW.token_hash;END IF;
 RETURN NEW;
END $trigger$;

CREATE OR REPLACE FUNCTION machine_presence_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; runtime JSONB; rows JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT jsonb_build_object('enrollment_state',m.enrollment_state,'desired_revision',m.desired_revision,'last_received_at',m.last_received_at,'heartbeat',m.heartbeat::TEXT,'payload',s.payload::TEXT)
 INTO runtime FROM machine_runtime m LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id
 WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id';
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.node_id,r.member_id),'[]'::JSONB) INTO rows FROM (
 SELECT n.id AS node_id,n.name AS node_name,u.id AS member_id,u.display_name,(j->>'active_ips')::INTEGER AS active_ips
 FROM machine_presence_runtime s CROSS JOIN LATERAL jsonb_array_elements(s.payload->'nodes') v CROSS JOIN LATERAL jsonb_array_elements(v->'members') j
 JOIN node_instances n ON n.id=v->>'node_id' AND n.machine_id=s.machine_id AND n.archived_at IS NULL
 JOIN members u ON u.id=j->>'member_id' AND u.status='active'
 WHERE s.machine_id=p_input->>'machine' AND (p_input->>'node_id'='' OR n.id=p_input->>'node_id')
 AND (n.id>p_input->>'node' OR (n.id=p_input->>'node' AND u.id>p_input->>'member'))
 AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.member_id=u.id AND g.revision=(v->>'revision')::BIGINT)
 ORDER BY n.id,u.id LIMIT 51)r;
 RETURN jsonb_build_object('data',jsonb_build_object('runtime',runtime,'rows',rows));
END $fn$;

CREATE OR REPLACE FUNCTION machine_usage_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; rows JSONB; result JSONB; v_from TEXT; v_period JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF NOT EXISTS(SELECT 1 FROM machines m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id') THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='machine_usage_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.node_id,r.member_id),'[]'::JSONB) INTO rows FROM (
   SELECT c.node_id,n.name AS node_name,n.archived_at IS NOT NULL AS archived,c.member_id,u.display_name,max(c.sampled_at) AS last_sampled_at,sum(c.upload_bytes::NUMERIC)::TEXT AS upload_bytes,sum(c.download_bytes::NUMERIC)::TEXT AS download_bytes
   FROM node_usage_current_counters c JOIN node_instances n ON n.id=c.node_id AND n.machine_id=c.machine_id JOIN members u ON u.id=c.member_id
   WHERE c.machine_id=p_input->>'machine' AND (p_input->>'node_id'='' OR c.node_id=p_input->>'node_id') AND (c.node_id>p_input->>'node' OR (c.node_id=p_input->>'node' AND c.member_id>p_input->>'member'))
   GROUP BY c.node_id,n.name,n.archived_at,c.member_id,u.display_name ORDER BY c.node_id,c.member_id LIMIT 51)r;
  RETURN jsonb_build_object('data',jsonb_build_object('machine_id',p_input->>'machine','basis','reported_epoch_high_watermarks','items',CASE WHEN jsonb_array_length(rows)>50 THEN rows-50 ELSE rows END,'next_cursor',CASE WHEN jsonb_array_length(rows)>50 THEN (rows->49->>'node_id')||'/'||(rows->49->>'member_id') END));
 END IF;
 result:=jsonb_build_object('machine_id',p_input->>'machine','basis','received_deduplicated_deltas','timezone','UTC','observed_at',p_input->>'observed');
 FOREACH v_from IN ARRAY ARRAY['day','month'] LOOP
  SELECT jsonb_build_object('from',p_input->>v_from,'batch_count',count(DISTINCT b.batch_id),'upload_bytes',COALESCE(sum((j->>'upload_bytes')::NUMERIC),0)::TEXT,'download_bytes',COALESCE(sum((j->>'download_bytes')::NUMERIC),0)::TEXT,'total_bytes',COALESCE(sum((j->>'upload_bytes')::NUMERIC+(j->>'download_bytes')::NUMERIC),0)::TEXT) INTO v_period
  FROM node_usage_batches b LEFT JOIN LATERAL jsonb_array_elements(b.delta_payload)j ON TRUE WHERE b.machine_id=p_input->>'machine' AND b.received_at>=p_input->>v_from AND b.received_at<=p_input->>'observed';
  result:=result||jsonb_build_object(v_from,v_period);
 END LOOP;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION machine_history_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; result JSONB; v_count INTEGER; v_bytes BIGINT;
BEGIN
 IF p_action='machine_history_prune' THEN
  IF (p_input->>'batch_size')::INTEGER NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'invalid cleanup batch size';END IF;
  WITH page AS MATERIALIZED (SELECT j.machine_id,j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.received_at<p_input->>'cutoff' AND (EXISTS(SELECT 1 FROM machines m WHERE m.id=j.machine_id AND m.enrollment_state='revoked') OR EXISTS(SELECT 1 FROM machine_heartbeat_journal newer WHERE newer.machine_id=j.machine_id AND (newer.received_at,newer.generation,newer.sequence)>(j.received_at,j.generation,j.sequence))) ORDER BY j.received_at LIMIT (p_input->>'batch_size')::INTEGER)
  DELETE FROM machine_heartbeat_journal j USING page WHERE (j.machine_id,j.received_at,j.generation,j.sequence)=(page.machine_id,page.received_at,page.generation,page.sequence);
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN jsonb_build_object('data',jsonb_build_object('deleted',v_count));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF NOT EXISTS(SELECT 1 FROM machines m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id') THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='machine_traffic_read' THEN
  IF NOT EXISTS(SELECT 1 FROM node_instances WHERE id=p_input->>'node' AND machine_id=p_input->>'machine') THEN RETURN jsonb_build_object('error','not_found');END IF;
  WITH page AS MATERIALIZED(SELECT payload,sample_order,batch_id FROM node_usage_batches WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node' AND sample_order>=p_input->>'start' AND sample_order<p_input->>'end' ORDER BY sample_order,batch_id LIMIT 2001)
  SELECT count(*),COALESCE(sum(length(payload::TEXT)),0),COALESCE(jsonb_agg(payload ORDER BY sample_order,batch_id),'[]'::JSONB) INTO v_count,v_bytes,result FROM page;
  IF v_count>2000 OR v_bytes>8388608 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('boundary',(SELECT removed_through FROM usage_history_boundaries WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node'),'batches',result);
 ELSIF p_action='machine_presence_history' THEN
  IF p_input->>'node' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM node_instances WHERE id=p_input->>'node' AND machine_id=p_input->>'machine') THEN RETURN jsonb_build_object('error','not_found');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.sampled_at,r.boot_id,r.sequence),'[]'::JSONB) INTO result FROM (
   SELECT j.boot_id,j.sequence,(j.presence_payload->>'applied_revision')::BIGINT AS applied_revision,j.presence_payload->>'sampled_at' AS sampled_at,
    CASE WHEN p_input->>'node' IS NULL THEN (j.presence_summary->>'online_members')::BIGINT ELSE (SELECT (value->>'online_members')::BIGINT FROM jsonb_array_elements(j.presence_summary->'node_counts') WHERE value->>'node_id'=p_input->>'node') END AS online_members
   FROM machine_heartbeat_journal j WHERE j.machine_id=p_input->>'machine' AND j.presence_payload IS NOT NULL AND j.received_at>=p_input->>'received_from' AND j.received_at<=p_input->>'received_to' AND (j.presence_payload->>'sampled_at')::TIMESTAMPTZ>=(p_input->>'sample_from')::TIMESTAMPTZ AND (j.presence_payload->>'sampled_at')::TIMESTAMPTZ<=(p_input->>'sample_to')::TIMESTAMPTZ ORDER BY j.presence_payload->>'sampled_at',j.boot_id,j.sequence LIMIT 20001)r;
 ELSIF p_action='machine_resource_history' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.received_at,r.boot_id,r.sequence),'[]'::JSONB) INTO result FROM (
   SELECT boot_id,sequence,payload->>'sampled_at' AS sampled_at,received_at,payload->'resources' AS resources FROM machine_heartbeat_journal WHERE machine_id=p_input->>'machine' AND received_at>=p_input->>'lower' AND received_at<p_input->>'to' ORDER BY received_at,boot_id,sequence LIMIT 20001)r;
  IF jsonb_array_length(result)>20000 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('machine_id',p_input->>'machine','from',p_input->>'from','to',p_input->>'to','retained_from',p_input->>'retained','points',result);
 ELSE RAISE EXCEPTION 'unknown history action';END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION machine_fleet_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';result JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 WITH authorized AS MATERIALIZED(SELECT m.* FROM machine_runtime m WHERE m.owner_id=p->>'id'),
 rows AS (SELECT m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat::TEXT AS heartbeat,
 jsonb_build_object('boot_id',s.payload->>'boot_id','sequence',s.payload->'sequence','applied_revision',s.payload->'applied_revision','sampled_at',s.payload->>'sampled_at')::TEXT AS observation,
 (SELECT COALESCE(jsonb_agg(DISTINCT u.id),'[]'::JSONB)::TEXT FROM jsonb_array_elements(s.payload->'nodes')v CROSS JOIN LATERAL jsonb_array_elements(v->'members')j JOIN node_instances n ON n.id=v->>'node_id' AND n.machine_id=m.id AND n.archived_at IS NULL AND n.paused=0 AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(v->>'revision')::BIGINT JOIN members u ON u.id=j->>'member_id' AND u.status='active' WHERE (j->>'active_ips')::INTEGER>0 AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.member_id=u.id AND g.revision=(v->>'revision')::BIGINT)) AS online_members,
 (SELECT count(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL) AS current_nodes,
 (SELECT count(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL AND paused=1) AS paused_nodes,
 (SELECT count(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NOT NULL) AS archived_nodes FROM authorized m LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id),
 batches AS MATERIALIZED(SELECT b.* FROM node_usage_batches b JOIN authorized a ON a.id=b.machine_id WHERE b.received_at>=p_input->>'month' AND b.received_at<=p_input->>'observed')
 SELECT jsonb_build_object('rows',(SELECT COALESCE(jsonb_agg(to_jsonb(r)),'[]'::JSONB) FROM rows r),'batch_count',(SELECT count(*) FROM batches),'upload_bytes',COALESCE(sum((j->>'upload_bytes')::NUMERIC),0)::TEXT,'download_bytes',COALESCE(sum((j->>'download_bytes')::NUMERIC),0)::TEXT) INTO result FROM batches CROSS JOIN LATERAL jsonb_array_elements(delta_payload)j;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION node_control_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';m machines%ROWTYPE;n node_instances%ROWTYPE;result JSONB;v_write BOOLEAN:=p_action='node_state_set';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,CASE WHEN v_write THEN 'machines:write' ELSE 'machines:read' END)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'machine' AND owner_id=p->>'id' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN v_write THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT * INTO n FROM node_instances WHERE id=p_input->>'node' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN v_write THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 IF v_write THEN
  IF n.archived_at IS NOT NULL OR m.revision<>(p_input->>'machine_revision')::BIGINT OR m.desired_revision>=9007199254740991 OR NOT(m.enrollment_state='paired' OR ((p_input->>'paused')::BOOLEAN AND m.enrollment_state='revoked')) OR (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) IS DISTINCT FROM (p_input->>'node_revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE node_instances SET paused=CASE WHEN (p_input->>'paused')::BOOLEAN THEN 1 ELSE 0 END WHERE id=n.id;
  UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=n.id);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',p->>'id',CASE WHEN (p_input->>'paused')::BOOLEAN THEN 'node.paused' ELSE 'node.resumed' END,n.id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
 ELSIF p_action<>'node_health_read' THEN RAISE EXCEPTION 'unknown node action';END IF;
 SELECT jsonb_build_object('enrollment_state',runtime.enrollment_state,'desired_revision',runtime.desired_revision,'heartbeat',runtime.heartbeat::TEXT,'last_received_at',runtime.last_received_at,'node_id',n.id,'protocol',n.protocol,'paused',n.paused,'archived_at',n.archived_at,'revision',(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1),'payload',s.payload::TEXT,'dns_observation',d.observation::TEXT,'expected_revision',e.node_revision,'expected_ipv4',e.ipv4::TEXT,'expected_ipv6',e.ipv6::TEXT) INTO result FROM machine_runtime runtime LEFT JOIN machine_presence_runtime s ON s.machine_id=runtime.id LEFT JOIN node_dns_observations d ON d.node_id=n.id LEFT JOIN node_dns_expectations e ON e.node_id=n.id WHERE runtime.id=m.id;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION manual_dns_access_v1(p JSONB,p_machine TEXT,p_connection TEXT,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated'))
 AND EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.owner_id=m.owner_id WHERE m.id=p_machine AND d.id=p_connection AND m.owner_id=p->>'id')
$$;

CREATE OR REPLACE FUNCTION manual_dns_connection_access_v1(p JSONB,p_id TEXT,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated'))
 AND EXISTS(SELECT 1 FROM dns_connections d WHERE d.id=p_id AND d.owner_id=p->>'id' AND d.site_node_id IS NULL)
$$;

CREATE OR REPLACE FUNCTION manual_dns_connections_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';d dns_connections%ROWTYPE;k api_keys%ROWTYPE;r operation_receipts%ROWTYPE;result JSONB;v_id TEXT:=x->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_available BOOLEAN:=FALSE;v_count INTEGER;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='manual_dns_clean_receipts' THEN
  v_count:=(x->>'limit')::INTEGER;IF v_count NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('dns_connection','dns_connection_revocation','dns_operation','dns_binding') AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at,id LIMIT v_count);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('dns_connection','dns_connection_revocation','dns_operation','dns_binding') AND created_at<v_now-604800 ORDER BY created_at,id LIMIT v_count);
 ELSIF p_action='manual_dns_receipt' THEN
  SELECT * INTO r FROM operation_receipts WHERE id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF x->>'category'='connection' THEN
   SELECT EXISTS(SELECT 1 FROM dns_connections WHERE id=r.resource_id AND manual_dns_connection_access_v1(p,id,TRUE) AND ((r.resource_kind='dns_connection' AND status='active') OR (r.resource_kind='dns_connection_revocation' AND status='revoked'))) INTO v_available;
  ELSIF x->>'category'='binding' THEN
   SELECT EXISTS(SELECT 1 FROM (SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_bindings UNION ALL SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_binding_history)b JOIN node_instances n ON n.id=b.node_id WHERE b.operation_id=r.resource_id AND r.resource_kind='dns_binding' AND b.owner_id=p->>'id' AND manual_dns_access_v1(p,n.machine_id,b.connection_id,TRUE)) INTO v_available;
  ELSE SELECT EXISTS(SELECT 1 FROM dns_operations o WHERE o.id=r.resource_id AND r.resource_kind='dns_operation' AND o.owner_id=p->>'id' AND manual_dns_access_v1(p,o.machine_id,o.connection_id,TRUE)) INTO v_available;END IF;
  result:=to_jsonb(r)||jsonb_build_object('available',CASE WHEN v_available THEN 1 ELSE 0 END);
 ELSIF p_action='dns_connection_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.id),'[]'::JSONB) INTO result FROM (SELECT id,name,provider,zone_id,zone_name,names::JSONB,revision,status,created_at,updated_at,'not_checked'::TEXT AS verification FROM dns_connections WHERE id>COALESCE(x->>'cursor','') AND manual_dns_connection_access_v1(p,id,FALSE) ORDER BY id LIMIT 51)row;
  result:=jsonb_build_object('items',CASE WHEN jsonb_array_length(result)>50 THEN result-50 ELSE result END,'next_cursor',CASE WHEN jsonb_array_length(result)>50 THEN result->49->>'id' END);
 ELSIF p_action='dns_connection_create' THEN
  PERFORM 1 FROM members WHERE id=p->>'id' FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'dns:write')) OR (SELECT count(*) FROM dns_connections WHERE owner_id=p->>'id' AND status='active' AND site_node_id IS NULL)>=20 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO dns_connections(id,owner_id,name,provider,zone_id,zone_name,names,revision,status,token_sealed,created_at,updated_at) VALUES(v_id,p->>'id',x->'input'->>'name','cloudflare',x->'input'->>'zone_id',x->'input'->>'zone_name',(x->'input'->'names')::TEXT,1,'active',x->>'sealed',v_now,v_now);
  PERFORM manual_dns_audit_v1(x,'dns_connection.created',v_id,'dns_connection',v_id,p_request);
 ELSE
  SELECT * INTO d FROM dns_connections WHERE id=v_id AND manual_dns_connection_access_v1(p,id,p_action<>'dns_connection_read') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='dns_connection_read' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  IF p_action='dns_connection_read' THEN result:=to_jsonb(d)-'owner_id'-'token_sealed'-'site_node_id'||jsonb_build_object('names',d.names::JSONB,'verification','not_checked');
  ELSE
   IF d.status<>'active' OR d.revision IS DISTINCT FROM (x->>'revision')::BIGINT OR d.revision>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='dns_connection_credential' THEN result:=to_jsonb(d);
   ELSIF p_action='dns_connection_replace' THEN
    UPDATE dns_connections SET revision=revision+1,token_sealed=x->>'sealed',status=CASE WHEN x->>'sealed' IS NULL THEN 'revoked' ELSE 'active' END,updated_at=v_now WHERE id=v_id;
    PERFORM manual_dns_audit_v1(x,CASE WHEN x->>'sealed' IS NULL THEN 'dns_connection.revoked' ELSE 'dns_connection.rotated' END,v_id,CASE WHEN x->>'sealed' IS NULL THEN 'dns_connection_revocation' ELSE 'dns_connection' END,v_id,p_request);
   ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION manual_dns_previews_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';i JSONB:=x->'input';v JSONB:=x->'data';m machines%ROWTYPE;n node_instances%ROWTYPE;d dns_connections%ROWTYPE;b node_domain_bindings%ROWTYPE;result JSONB;v_preview JSONB;v_stored JSONB;v_node_revision BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_changed INTEGER;v_available BOOLEAN;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=x->>'machine' AND owner_id=p->>'id' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO n FROM node_instances WHERE id=x->>'node' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT max(revision) INTO v_node_revision FROM node_config_versions WHERE node_id=n.id AND sealed=1;
 IF p_action='manual_dns_binding_read' THEN
  SELECT jsonb_build_object('active',(SELECT to_jsonb(row) FROM(SELECT binding_row.*,o.node_revision,connection_row.name AS connection_name,connection_row.status AS connection_status,CASE WHEN manual_dns_access_v1(p,m.id,connection_row.id,FALSE) THEN 1 ELSE 0 END AS available FROM node_domain_bindings binding_row JOIN dns_operations o ON o.id=binding_row.operation_id JOIN dns_connections connection_row ON connection_row.id=binding_row.connection_id WHERE binding_row.node_id=n.id AND binding_row.owner_id=m.owner_id AND connection_row.owner_id=m.owner_id)row),
   'latest_detached',(SELECT to_jsonb(row) FROM(SELECT h.*,o.node_revision,connection_row.name AS connection_name,connection_row.status AS connection_status,CASE WHEN manual_dns_access_v1(p,m.id,connection_row.id,FALSE) THEN 1 ELSE 0 END AS available FROM node_domain_binding_history h JOIN dns_operations o ON o.id=h.operation_id JOIN dns_connections connection_row ON connection_row.id=h.connection_id WHERE h.node_id=n.id AND h.owner_id=m.owner_id AND connection_row.owner_id=m.owner_id AND h.reason<>'updated' ORDER BY h.detached_at DESC,h.operation_id DESC LIMIT 1)row)) INTO result;
  IF result->'active'->>'available'='0' OR result->'latest_detached'->>'available'='0' THEN RETURN jsonb_build_object('error','not_found');END IF;
 ELSIF p_action='manual_dns_binding_detach' THEN
  SELECT * INTO b FROM node_domain_bindings WHERE node_id=n.id AND owner_id=m.owner_id AND operation_id=x->>'operation' AND revision=(x->>'revision')::BIGINT AND manual_dns_access_v1(p,m.id,connection_id,TRUE) FOR UPDATE;
  IF NOT FOUND OR n.archived_at IS NOT NULL OR EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_domain_binding_history SELECT b.operation_id,b.node_id,b.owner_id,b.connection_id,b.zone_id,b.name,b.records,b.revision,b.created_at,v_now,'manual';
  DELETE FROM node_domain_bindings WHERE node_id=n.id;
  PERFORM manual_dns_audit_v1(x,'node.dns_binding.detached',n.id,'dns_binding',b.operation_id,p_request);
 ELSIF p_action IN('manual_dns_preview_read','manual_dns_mutation_preview_read') THEN
  IF p_action='manual_dns_preview_read' THEN SELECT to_jsonb(q) INTO v_stored FROM node_dns_previews q WHERE node_id=n.id;
  ELSE SELECT to_jsonb(q) INTO v_stored FROM node_dns_mutation_previews q WHERE node_id=n.id;END IF;
  SELECT * INTO d FROM dns_connections WHERE id=v_stored->>'connection_id' AND manual_dns_access_v1(p,m.id,id,FALSE);
  IF NOT FOUND OR n.archived_at IS NOT NULL OR (p_action='manual_dns_preview_read' AND d.status<>'active') THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF d.status<>'active' OR d.revision<>(v_stored->>'connection_revision')::BIGINT OR v_node_revision<>(v_stored->>'node_revision')::BIGINT OR (v_stored->>'expires_at')::BIGINT<=v_now THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='manual_dns_mutation_preview_read' AND NOT EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=n.id AND operation_id=v_stored->>'binding_operation_id' AND revision=(v_stored->>'binding_revision')::BIGINT AND owner_id=m.owner_id AND connection_id=d.id AND zone_id=d.zone_id AND d.names::JSONB ? name) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  result:=(v_stored->>'preview')::JSONB||jsonb_build_object('consumed',EXISTS(SELECT 1 FROM dns_operations WHERE preview_id=v_stored->>'id'));
 ELSE
  IF NOT manual_dns_live_v1(p,m.id,n.id,i,COALESCE((x->>'recovering')::BOOLEAN,FALSE)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action LIKE 'manual_dns_mutation_%' THEN
   SELECT binding.* INTO b FROM node_domain_bindings binding JOIN dns_connections connection_row ON connection_row.id=binding.connection_id WHERE binding.node_id=n.id AND binding.owner_id=m.owner_id AND binding.connection_id=i->>'connection_id' AND binding.zone_id=connection_row.zone_id AND binding.operation_id=i->>'binding_operation_id' AND binding.revision=(i->>'binding_revision')::BIGINT AND connection_row.names::JSONB ? binding.name FOR UPDATE OF binding;
   IF NOT FOUND OR EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  IF p_action='manual_dns_authorize' THEN RETURN jsonb_build_object('data',NULL);
  ELSIF p_action='manual_dns_mutation_context' THEN result:=to_jsonb(b);
  ELSIF p_action IN('manual_dns_preview_save','manual_dns_mutation_preview_save') THEN
   IF (v->>'expires_at')::BIGINT<=v_now THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='manual_dns_preview_save' THEN
    INSERT INTO node_dns_previews(node_id,id,connection_id,node_revision,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(n.id,v->>'id',i->>'connection_id',(i->>'node_revision')::BIGINT,(i->>'connection_revision')::BIGINT,x->>'started_at',(v->>'expires_at')::BIGINT,v::TEXT,i::TEXT,x->>'authority',x->>'records') ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,connection_id=excluded.connection_id,node_revision=excluded.node_revision,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_previews.started_at;
   ELSE
    INSERT INTO node_dns_mutation_previews(node_id,id,binding_operation_id,binding_revision,node_revision,connection_id,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(n.id,v->>'id',i->>'binding_operation_id',(i->>'binding_revision')::BIGINT,(i->>'node_revision')::BIGINT,i->>'connection_id',(i->>'connection_revision')::BIGINT,v->>'started_at',(v->>'expires_at')::BIGINT,(v->'preview')::TEXT,(v->'intent')::TEXT,v->>'authority',v->>'records') ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,binding_operation_id=excluded.binding_operation_id,binding_revision=excluded.binding_revision,node_revision=excluded.node_revision,connection_id=excluded.connection_id,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_mutation_previews.started_at;
   END IF;
   GET DIAGNOSTICS v_changed=ROW_COUNT;IF v_changed<>1 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   PERFORM manual_dns_audit_v1(x,'node.dns_preview.created',n.id,NULL,NULL,p_request);
  ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

DROP TRIGGER source_refresh_key_revoke ON api_keys;
CREATE TRIGGER source_refresh_key_revoke AFTER UPDATE OF revoked_at,expires_at,token_hash ON api_keys
 FOR EACH ROW EXECUTE FUNCTION source_refresh_revoke_v1();
DROP TRIGGER certificate_renewal_key_revoked ON api_keys;
CREATE TRIGGER certificate_renewal_key_revoked AFTER UPDATE OF revoked_at,expires_at,token_hash ON api_keys
 FOR EACH ROW EXECUTE FUNCTION certificate_renewal_key_revoked_v1();
CREATE OR REPLACE FUNCTION node_archive_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;m machines%ROWTYPE;n node_instances%ROWTYPE;v_revision BIGINT;v_pending BOOLEAN;v_affected_count BIGINT;v_affected JSONB;v_retained INTEGER;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_created TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated','machines',p_input->>'machine_id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'machine_id' AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='node_archive' OR COALESCE((p_input->>'conflict_on_missing')::BOOLEAN,FALSE) THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT * INTO n FROM node_instances WHERE id=p_input->>'node_id' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='node_archive' OR COALESCE((p_input->>'conflict_on_missing')::BOOLEAN,FALSE) THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT max(revision) INTO v_revision FROM node_config_versions WHERE node_id=n.id AND sealed=1;
 v_pending:=EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN('pending','submitting','unconfirmed'));
 SELECT COALESCE((SELECT jsonb_array_length(records::JSONB) FROM node_domain_bindings WHERE node_id=n.id),0) INTO v_retained;
 IF p_action='node_archive_impact' THEN
  WITH affected AS (
   SELECT member.id,member.display_name FROM members member WHERE member.status='active' AND member.id IN(
    SELECT g.member_id FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v_revision
    UNION SELECT sub.owner_id FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) input
     JOIN source_managed_nodes binding ON binding.source_id=input->>'source_id' AND binding.node_id=n.id
     WHERE input->'selector'->>'mode' IN('all','rules') OR input->'selector'->'node_ids' ? n.id
   )
  ) SELECT (SELECT count(*) FROM affected),
   (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page.id),'[]'::JSONB) FROM(SELECT * FROM affected ORDER BY id LIMIT 50) page)
   INTO v_affected_count,v_affected;
  RETURN jsonb_build_object('data',jsonb_build_object('node_id',n.id,'node_revision',v_revision,'machine_revision',m.revision,'can_archive',n.archived_at IS NULL AND NOT v_pending AND m.enrollment_state IN('paired','revoked'),'dns_operation_pending',v_pending,'retained_dns_records',v_retained,'affected_members',v_affected,'affected_member_count',v_affected_count));END IF;
 IF p_action<>'node_archive' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_pending THEN RETURN jsonb_build_object('error','node_dns_pending');END IF;
 IF v_retained>0 AND NOT COALESCE((p_input->>'retain_dns_records')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','dns_retention_confirmation_required');END IF;
 IF m.revision IS DISTINCT FROM (p_input->>'machine_revision')::BIGINT OR v_revision IS DISTINCT FROM (p_input->>'node_revision')::BIGINT OR m.desired_revision>=9007199254740991 OR m.enrollment_state NOT IN('paired','revoked') OR n.archived_at IS NOT NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,v_now,'node_archived' FROM node_domain_bindings WHERE node_id=n.id;
 DELETE FROM node_domain_bindings WHERE node_id=n.id;
 UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=n.id);
 DELETE FROM source_managed_nodes WHERE node_id=n.id;
 UPDATE node_instances SET archived_at=v_created WHERE id=n.id;
 DELETE FROM node_listeners WHERE node_id=n.id;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.archived',n.id,v_created,p_request_id);
 RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
END $fn$;

ALTER TABLE api_keys DROP COLUMN scopes, DROP COLUMN resource_policy;
