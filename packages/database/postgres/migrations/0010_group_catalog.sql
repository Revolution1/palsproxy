ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group'));
CREATE FUNCTION group_catalog_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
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
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN g.status='active' AND (p->>'kind'='session' OR k.resource_policy::JSONB->'groups'->'existing_ids' ? g.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts o JOIN member_groups g ON g.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='group' AND g.created_by=actor.id;
 WHEN 'group_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o JOIN member_groups g ON g.id=o.resource_id WHERE o.resource_kind='group' AND g.created_by=actor.id AND o.expires_at<=v_now AND (o.response_sealed IS NOT NULL OR o.response_json IS NOT NULL) ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o JOIN member_groups g ON g.id=o.resource_id WHERE o.resource_kind='group' AND g.created_by=actor.id AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION group_catalog_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION group_catalog_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION group_catalog_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $grant$;
