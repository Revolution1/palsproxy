ALTER TABLE audit_events ADD COLUMN egress_change JSONB;
CREATE OR REPLACE FUNCTION audit_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;f JSONB:=p_input->'filters';actor members%ROWTYPE;result JSONB;admin BOOLEAN:=p_action='audit_admin';
BEGIN
 -- Service-only delivery from the site DO. The administrator was authenticated
 -- at mutation time. Never replay a user's credential to record a committed change.
 IF p_action='audit_egress' THEN
   IF (p_input->>'action') NOT IN ('egress.add','egress.remove','egress.enable','egress.disable','egress.promote','egress.rotate')
      OR jsonb_typeof(p_input->'egress_change') IS DISTINCT FROM 'object'
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,egress_change)
   VALUES(p_input->>'id',p_input->>'actor_id',p_input->>'action',p_input->>'resource_id',p_input->>'created_at',p_request_id,p_input->'egress_change')
   ON CONFLICT(id) DO NOTHING;
   RETURN jsonb_build_object('ok',true);
 END IF;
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
 SELECT COALESCE(jsonb_agg(CASE WHEN admin THEN jsonb_build_object('id',e.id,'actor_id',e.actor_id,'actor_name',m.display_name,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'request_id',e.request_id,'task_id',e.task_id,'resource_revision',e.resource_revision,'target',NULL) || CASE WHEN p_input->>'include_egress_change'='true' AND e.egress_change IS NOT NULL THEN jsonb_build_object('egress_change',e.egress_change) ELSE '{}'::jsonb END ELSE jsonb_build_object('id',e.id,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'target_kind',COALESCE(t.kind,gen.kind),'target_id',COALESCE(t.id,gen.id),'target_name',COALESCE(t.name,gen.name),'target_parent_id',gen.parent_id,'target_version',gen.version) END ORDER BY e.created_at_order DESC,e.id DESC),'[]'::JSONB) INTO result FROM events e LEFT JOIN members m ON m.id=e.actor_id LEFT JOIN targets t ON t.event_id=e.id LEFT JOIN LATERAL (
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
