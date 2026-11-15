CREATE FUNCTION group_snapshot_v1(p JSONB,p_id TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $snapshot$
 SELECT jsonb_build_object(
  'group',jsonb_build_object('id',g.id,'name',g.name,'revision',g.revision,'status',g.status),
  'members',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id),'[]'::JSONB) FROM members),
  'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',mg.id,'status',mg.status,'members',(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB) FROM member_group_members WHERE group_id=mg.id)) ORDER BY mg.id),'[]'::JSONB) FROM member_groups mg),
  'sources',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'status',s.status,'excluded',s.sharing->'excluded_member_ids','grants',(SELECT COALESCE(jsonb_agg(jsonb_build_object('group_id',group_id,'member_id',member_id) ORDER BY group_id,member_id),'[]'::JSONB) FROM source_group_grants WHERE source_id=s.id)) ORDER BY s.id),'[]'::JSONB) FROM sources s WHERE s.visibility='groups' AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=p_id) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)),
  'key_policy',CASE WHEN p->>'kind'='key' THEN (SELECT scopes||resource_policy FROM api_keys WHERE id=p->>'key_id') END
 ) FROM member_groups g WHERE g.id=p_id;
$snapshot$;
CREATE FUNCTION group_change_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;v_id TEXT:=p_input->>'id';cfg JSONB:=p_input->'input';members_input JSONB;current_snapshot JSONB;result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'groups:manage','groups',v_id);
 IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='group_snapshot' OR p_input->>'snapshot' IS NOT NULL THEN
  IF p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.scopes::JSONB ? 'members:read') THEN RETURN jsonb_build_object('error','forbidden');END IF;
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
REVOKE ALL ON FUNCTION group_snapshot_v1(JSONB,TEXT),group_change_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION group_snapshot_v1(JSONB,TEXT),group_change_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION group_snapshot_v1(JSONB,TEXT),group_change_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $grant$;

CREATE OR REPLACE FUNCTION group_catalog_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;k api_keys%ROWTYPE;result JSONB;r JSONB:=p_input->'receipt';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='groups_list' THEN 'groups:read' ELSE 'groups:manage' END);
 IF NOT FOUND OR (p_action<>'groups_list' AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 CASE p_action
 WHEN 'groups_list' THEN
  WITH page AS MATERIALIZED(SELECT g.* FROM member_groups g WHERE g.id>COALESCE(p_input->>'cursor','') AND (actor.role<>'member' OR g.status='active') AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(k.resource_policy::JSONB->'groups'->'existing_ids') x WHERE x=g.id)) ORDER BY g.id LIMIT 51)
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'status',g.status,'revision',g.revision,
    'member_ids',(SELECT COALESCE(jsonb_agg(m.id ORDER BY m.id),'[]'::JSONB) FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id),
    'member_preview',CASE WHEN p->>'kind'='key' AND NOT k.scopes::JSONB ? 'members:read' THEN '[]'::JSONB ELSE (SELECT COALESCE(jsonb_agg(to_jsonb(v) ORDER BY v.display_name,v.id),'[]'::JSONB) FROM (SELECT m.id,m.display_name,m.avatar_hash FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g.id ORDER BY m.display_name,m.id LIMIT 3) v) END) ORDER BY g.id),'[]'::JSONB) INTO result FROM page g;
 WHEN 'group_create' THEN
  IF p->>'kind'='key' AND (COALESCE((k.resource_policy::JSONB->'groups'->>'allow_create')::BOOLEAN,FALSE)=FALSE OR jsonb_array_length(k.resource_policy::JSONB->'groups'->'existing_ids')>=100) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'group' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO member_groups(id,name,created_by,created_at) VALUES(p_input->>'id',p_input->>'name',actor.id,p_input->>'created_at');
  IF p->>'kind'='key' THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{groups,existing_ids}',(resource_policy::JSONB->'groups'->'existing_ids')||jsonb_build_array(p_input->>'id'))::TEXT WHERE id=k.id;END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','group',r->>'resource_id',r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'group.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'group_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN g.status='active' AND (p->>'kind'='session' OR k.resource_policy::JSONB->'groups'->'existing_ids' ? g.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts o LEFT JOIN member_groups g ON g.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='group' AND (g.created_by=actor.id OR EXISTS(SELECT 1 FROM audit_events a WHERE a.resource_id=o.resource_id AND a.action='group.created' AND a.actor_id=actor.id));
 WHEN 'group_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o WHERE o.resource_kind='group' AND o.expires_at<=v_now AND (o.response_sealed IS NOT NULL OR o.response_json IS NOT NULL) ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o WHERE o.resource_kind='group' AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
