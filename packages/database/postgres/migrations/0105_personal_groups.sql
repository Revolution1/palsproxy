-- Personal groups use the existing immutable creator. Never grant through another principal’s group.
CREATE INDEX member_groups_by_creator ON member_groups(created_by,id);
CREATE OR REPLACE FUNCTION audit_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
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
  AND (NOT admin OR f->>'actor_id' IS NULL OR e.actor_id=f->>'actor_id') AND (f->>'result' IS NULL OR e.result=f->>'result')
  AND (COALESCE(p_input->>'cursor','')='' OR (e.created_at_order,e.id)<(SELECT created_at_order,id FROM audit_events WHERE id=p_input->>'cursor' AND (admin OR actor_id=actor.id)))
  ORDER BY e.created_at_order DESC,e.id DESC LIMIT 51
 ),targets AS (
  -- Identity targets; business targets below reuse current authorization.
  SELECT e.id AS event_id,'member'::TEXT AS kind,m.id,m.display_name AS name FROM events e JOIN members m ON m.id=e.resource_id WHERE e.action LIKE 'member.%' AND m.status='active'
  UNION ALL SELECT e.id,'account',m.id,m.display_name FROM events e JOIN members m ON m.id=e.resource_id WHERE (e.action LIKE 'auth.%' OR e.action LIKE 'sessions.%') AND m.id=actor.id
  UNION ALL SELECT e.id,'api_key',k.id,k.name FROM events e JOIN api_keys k ON k.id=e.resource_id WHERE e.action LIKE 'api_key.%' AND k.member_id=actor.id
  UNION ALL SELECT e.id,'invitation',i.id,NULL::TEXT FROM events e JOIN invitations i ON i.id=e.resource_id WHERE e.action LIKE 'invitation.%' AND actor.role IN('owner','admin') AND (actor.role='owner' OR i.created_by=actor.id)
  UNION ALL SELECT e.id,'site','instance',i.site_name FROM events e CROSS JOIN instance_state i WHERE (e.action LIKE 'site.%' OR e.action LIKE 'instance.%') AND i.id=1 AND actor.role IN('owner','admin')
  UNION ALL SELECT e.id,'group',g.id,g.name FROM events e JOIN member_groups g ON g.id=e.resource_id WHERE e.action LIKE 'group.%' AND g.created_by=actor.id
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
 UNION ALL
 SELECT 'machine',m.id,m.name,NULL::INTEGER,NULL::TEXT FROM machines m
 WHERE m.id=e.resource_id AND m.owner_id=actor.id AND m.deleted_at IS NULL AND e.action LIKE 'machine.%'
 UNION ALL
 SELECT 'node',n.id,n.name,NULL::INTEGER,m.id FROM node_instances n JOIN machines m ON m.id=n.machine_id
 WHERE n.id=e.resource_id AND m.owner_id=actor.id AND m.deleted_at IS NULL
 AND (e.action LIKE 'node.%' OR e.action='agent.node_members_reconciled')
 )gen ON TRUE;
 RETURN jsonb_build_object('data',result);
END $function$;

CREATE OR REPLACE FUNCTION group_catalog_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;r JSONB:=p_input->'receipt';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='groups_list' THEN 'groups:read' ELSE 'groups:manage' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 CASE p_action
 WHEN 'groups_list' THEN
  WITH page AS MATERIALIZED(SELECT g.* FROM member_groups g WHERE g.id>COALESCE(p_input->>'cursor','') AND g.created_by=actor.id ORDER BY g.id LIMIT 51)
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
END $function$;

CREATE OR REPLACE FUNCTION group_change_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;v_id TEXT:=p_input->>'id';cfg JSONB:=p_input->'input';members_input JSONB;current_snapshot JSONB;result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'groups:manage','groups',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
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
  UPDATE member_groups SET name=cfg->>'name',status=cfg->>'status',revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER AND (members_input IS NULL OR status='active');
 WHEN 'group_members' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER AND status='active';
 WHEN 'group_delete' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='group_delete' THEN
  UPDATE sources s SET visibility=CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END,
    sharing=jsonb_set(jsonb_set(sharing,'{visibility}',to_jsonb(CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END)),'{groups}',(SELECT COALESCE(jsonb_agg(x),'[]'::JSONB) FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'<>v_id)),revision=revision+1
    WHERE s.owner_id=actor.id AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=v_id);
  DELETE FROM member_group_members WHERE group_id=v_id;
  DELETE FROM member_groups WHERE id=v_id;
 ELSIF members_input IS NOT NULL THEN
  DELETE FROM member_group_members WHERE group_id=v_id;
  INSERT INTO member_group_members(group_id,member_id) SELECT v_id,jsonb_array_elements_text(members_input);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE p_action WHEN 'group_delete' THEN 'group.deleted' WHEN 'group_members' THEN 'group.members_updated' ELSE 'group.updated' END,v_id,p_input->>'created_at',p_request_id);
 RETURN jsonb_build_object('data',result);
END $function$;

CREATE OR REPLACE FUNCTION group_snapshot_v1(p jsonb, p_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path FROM CURRENT
AS $function$
 SELECT jsonb_build_object(
  'group',jsonb_build_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
  'members',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id),'[]'::JSONB) FROM members),
  'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',mg.id,'status',mg.status,'members',(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB) FROM member_group_members WHERE group_id=mg.id)) ORDER BY mg.id),'[]'::JSONB) FROM member_groups mg WHERE mg.created_by=p->>'id'),
  'sources',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',s.sharing->'excluded_member_ids','sharing_groups',s.sharing->'groups') ORDER BY s.id),'[]'::JSONB) FROM sources s WHERE s.owner_id=p->>'id' AND s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=p_id) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END))
 ) FROM member_groups g WHERE g.id=p_id AND g.created_by=p->>'id';
$function$;

CREATE OR REPLACE FUNCTION managed_node_audience_v1(p_node text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path FROM CURRENT
AS $function$
 SELECT COALESCE(jsonb_agg(u.id ORDER BY u.id),'[]'::JSONB) FROM members u WHERE u.status='active' AND EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN members owner ON owner.id=s.owner_id JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id
 WHERE n.id=p_node AND n.archived_at IS NULL AND m.enrollment_state='paired' AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND owner.status='active' AND m.owner_id=s.owner_id
 AND (u.id=s.owner_id OR (NOT (COALESCE(s.sharing::JSONB->'excluded_member_ids','[]'::JSONB) ? u.id) AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.created_by=s.owner_id AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=u.id))))))
$function$;

CREATE OR REPLACE FUNCTION member_directory_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;
BEGIN
 IF p_action<>'public_members' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 WITH page AS MATERIALIZED(
  SELECT m.id,m.display_name,m.bio,m.role,(SELECT 'https://avatars.githubusercontent.com/u/'||i.provider_user_id||'?s=128' FROM member_identities i WHERE i.member_id=m.id AND i.provider='github' AND i.provider_user_id ~ '^[1-9][0-9]{0,15}$') AS avatar_url FROM members m WHERE m.status='active' AND m.id>COALESCE(p_input->>'cursor','')
   AND (p_input->>'id' IS NULL OR m.id=p_input->>'id')
   AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id' AND g.created_by=actor.id))
   ORDER BY m.id LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(m)||jsonb_build_object(
   'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id),'[]'::JSONB) FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id AND g.created_by=actor.id AND g.status='active' WHERE gm.member_id=m.id),
   'visible_share_count',(SELECT count(*) FROM sources s WHERE s.owner_id=m.id AND s.visibility<>'private' AND s.status='active' AND (s.kind='managed' OR EXISTS(SELECT 1 FROM source_snapshots n WHERE n.id=s.snapshot_id AND n.source_id=s.id)) AND source_visible_v1(s,actor.id,NULL))
 ) ORDER BY m.id),'[]'::JSONB) INTO result FROM page m;
 RETURN jsonb_build_object('data',result);
END $function$;

CREATE OR REPLACE FUNCTION member_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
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
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.created_by=actor.id AND g.id=p_input->>'group_id')) ORDER BY m.id LIMIT 51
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
END $function$;

CREATE OR REPLACE FUNCTION notice_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;result JSONB;cfg JSONB:=p_input->'input';r JSONB:=p_input->'receipt';managed BOOLEAN:=COALESCE((p_input->>'managed')::BOOLEAN,FALSE);
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='notices_list' AND NOT managed THEN 'notices:read' ELSE 'site:manage' END);
 IF NOT FOUND OR ((p_action<>'notices_list' OR managed) AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action IN('notice_create','notice_edit') AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(cfg->'group_ids') s LEFT JOIN member_groups g ON g.id=s AND g.created_by=actor.id AND g.status='active' WHERE g.id IS NULL) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 CASE p_action
 WHEN 'notices_list' THEN
  WITH visible AS NOT MATERIALIZED(SELECT n.id,n.created_at,n.published_at FROM notices n WHERE (managed AND (n.audience='all' OR n.created_by=actor.id)) OR (NOT managed AND status='published' AND (audience='all' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(n.group_ids) s JOIN member_groups g ON g.id=s AND g.created_by=n.created_by AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=actor.id))))
  ,page AS MATERIALIZED(SELECT n.id FROM visible n WHERE COALESCE(p_input->>'cursor','')='' OR (CASE WHEN managed THEN n.created_at ELSE n.published_at END,n.id)<(SELECT CASE WHEN managed THEN created_at ELSE published_at END,id FROM visible WHERE id=p_input->>'cursor') ORDER BY CASE WHEN managed THEN n.created_at ELSE n.published_at END DESC,n.id DESC LIMIT 51)
  SELECT COALESCE(jsonb_agg(CASE WHEN managed THEN to_jsonb(t) ELSE jsonb_build_object('id',t.id,'title',t.title,'body',t.body,'published_at',t.published_at) END ORDER BY CASE WHEN managed THEN t.created_at ELSE t.published_at END DESC,t.id DESC),'[]'::JSONB) INTO result FROM page JOIN notices t ON t.id=page.id;
 WHEN 'notice_create' THEN
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'notice' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO notices(id,title,body,audience,group_ids,created_by,created_at,updated_at) VALUES(p_input->>'id',cfg->>'title',cfg->>'body',cfg->>'audience',cfg->'group_ids',actor.id,v_now,v_now);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','notice',r->>'resource_id',NULL,r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'notice.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_edit' THEN
  UPDATE notices SET title=cfg->>'title',body=cfg->>'body',audience=cfg->>'audience',group_ids=cfg->'group_ids',updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND status<>'published' AND (created_by=actor.id OR (audience='all' AND cfg->>'audience'='all'));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'notice.updated',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_transition' THEN
  IF (p_input->>'publish')::BOOLEAN THEN
   UPDATE notices n SET status='published',published_at=v_now,withdrawn_at=NULL,updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND (n.audience='all' OR n.created_by=actor.id) AND status<>'published' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(n.group_ids) s LEFT JOIN member_groups g ON g.id=s AND g.created_by=actor.id AND g.status='active' WHERE g.id IS NULL);
  ELSE UPDATE notices SET status='withdrawn',withdrawn_at=v_now,updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND (audience='all' OR created_by=actor.id) AND status='published';END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN (p_input->>'publish')::BOOLEAN THEN 'notice.published' ELSE 'notice.withdrawn' END,p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN n.revision=1 AND n.status='draft' THEN 1 ELSE 0 END) INTO result FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='notice' AND n.created_by=actor.id;
 WHEN 'notice_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.resource_kind='notice' AND n.created_by=actor.id AND o.expires_at<=v_now AND o.response_sealed IS NOT NULL ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.resource_kind='notice' AND n.created_by=actor.id AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $function$;

CREATE OR REPLACE FUNCTION source_edit_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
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
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE created_by=actor.id AND id=g->>'id' AND status='active' FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',purposes=COALESCE(edit->'purposes',purposes),visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=CASE WHEN kind='managed' THEN record ELSE COALESCE(edit->'record',record) END,revision=revision+1 WHERE id=v_id;
 END IF;
 IF p_action='source_update' THEN UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);END IF;
 IF p_action='source_update' AND current_source.status IS DISTINCT FROM edit->>'status' THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_metadata' THEN 'source.node_metadata_updated' WHEN p_action='source_record' THEN 'source.record_updated' ELSE 'source.updated' END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $function$;

CREATE OR REPLACE FUNCTION source_sharing_state_v1(p_source text, p_sharing jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path FROM CURRENT
AS $function$
 SELECT jsonb_build_object(
 'members',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id) FROM members),'[]'::JSONB),
 'groups',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'revision',g.revision,'status',g.status,'members',COALESCE((SELECT jsonb_agg(member_id ORDER BY member_id) FROM member_group_members WHERE group_id=g.id),'[]'::JSONB)) ORDER BY g.id) FROM member_groups g WHERE g.created_by=(SELECT owner_id FROM sources WHERE id=p_source) AND g.id IN(SELECT value->>'id' FROM jsonb_array_elements(p_sharing->'groups') UNION SELECT value->>'id' FROM sources s,jsonb_array_elements(s.sharing->'groups') WHERE s.id=p_source)),'[]'::JSONB));
$function$;

CREATE OR REPLACE FUNCTION source_sharing_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET statement_timeout TO '8s'
AS $function$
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
  IF src.revision IS DISTINCT FROM (snapshot->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF snapshot->>'audience_state' IS NOT NULL AND source_sharing_state_v1(v_id,proposal->'sharing') IS DISTINCT FROM (snapshot->>'audience_state')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='sharing_save' THEN
 FOR item IN SELECT value FROM jsonb_array_elements(proposal->'sharing'->'groups') LOOP
  IF NOT EXISTS(SELECT 1 FROM member_groups WHERE created_by=actor.id AND id=item->>'id' AND status='active' FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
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
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sharing_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $function$;

CREATE OR REPLACE FUNCTION source_usage_members_v1(p_id text)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE
 SET search_path FROM CURRENT
AS $function$
 WITH refs AS (
 SELECT sub.owner_id AS member_id,count(*) FILTER(WHERE sub.status='active') AS active_subscriptions,count(*) FILTER(WHERE sub.status='paused') AS paused_subscriptions FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=p_id) GROUP BY sub.owner_id
 ),recipients AS (SELECT member_id FROM refs UNION SELECT member_id FROM source_usage_summaries WHERE source_id=p_id),paths AS (
 SELECT m.id AS member_id,m.display_name,m.status AS member_status,COALESCE(r.active_subscriptions,0) AS active_subscriptions,COALESCE(r.paused_subscriptions,0) AS paused_subscriptions,u.first_distributed_at,u.last_distributed_at,COALESCE(u.distribution_count,0) AS distribution_count,m.id=s.owner_id AS is_owner,COALESCE(s.sharing->'excluded_member_ids' ? m.id,FALSE) AS excluded,s.status,s.distribution_paused,s.visibility,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.id),'[]'::JSONB) FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.created_by=s.owner_id AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=m.id) AS groups
 FROM recipients x JOIN members m ON m.id=x.member_id CROSS JOIN sources s LEFT JOIN refs r ON r.member_id=m.id LEFT JOIN source_usage_summaries u ON u.source_id=s.id AND u.member_id=m.id WHERE s.id=p_id
 ),annotated AS (
 SELECT p.*,CASE WHEN member_status<>'active' THEN 'member_inactive' WHEN status<>'active' THEN 'source_archived' WHEN distribution_paused THEN 'distribution_paused' WHEN is_owner THEN 'available' WHEN excluded THEN 'excluded' WHEN visibility='private' THEN 'private' WHEN visibility='circle' OR (visibility='groups' AND jsonb_array_length(groups)>0) THEN 'available' ELSE 'not_in_shared_group' END AS reason FROM paths p
 ) SELECT jsonb_build_object('member_id',member_id,'display_name',display_name,'active_subscriptions',active_subscriptions,'paused_subscriptions',paused_subscriptions,'first_distributed_at',first_distributed_at,'last_distributed_at',last_distributed_at,'distribution_count',distribution_count,'is_excluded',excluded AND NOT is_owner,'access_reason',reason,'current_access',CASE WHEN reason='available' THEN 'available' ELSE 'unavailable' END,
 'authorization',CASE WHEN member_status<>'active' THEN jsonb_build_object('kind','none') WHEN is_owner THEN jsonb_build_object('kind','owner') WHEN excluded THEN jsonb_build_object('kind','none') WHEN visibility='circle' THEN jsonb_build_object('kind','circle') WHEN visibility='groups' AND jsonb_array_length(groups)>0 THEN jsonb_build_object('kind','groups','groups',groups) ELSE jsonb_build_object('kind','none') END) FROM annotated;
$function$;

CREATE OR REPLACE FUNCTION source_visible_v1(s sources, p_member text, p_key text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path FROM CURRENT
AS $function$
 SELECT s.deleted_at IS NULL AND EXISTS(SELECT 1 FROM members m WHERE m.id=s.owner_id AND m.status='active')
 AND (s.owner_id=p_member OR (s.status='active' AND NOT COALESCE(s.sharing->'excluded_member_ids','[]'::JSONB) ? p_member
 AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.created_by=s.owner_id AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=p_member)))))
 AND (p_key IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p_key AND k.member_id=p_member AND k.revoked_at IS NULL AND k.expires_at>extract(epoch FROM clock_timestamp())));
$function$;

CREATE OR REPLACE FUNCTION source_write_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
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
   IF NOT EXISTS(SELECT 1 FROM member_groups WHERE created_by=actor.id AND id=v_group->>'id' AND status='active' FOR SHARE) THEN RAISE EXCEPTION 'revision_conflict';END IF;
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
END $function$;
