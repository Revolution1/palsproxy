CREATE FUNCTION subscription_apply_recipe_v1(p_action TEXT, p_input JSONB, p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE
 p JSONB:=p_input->'principal';
 application JSONB:=p_input->'application';
 asset TEXT:=application->>'recipe_id';
 target_kind TEXT:=application->>'kind';
 target_version BIGINT:=(application->>'version')::BIGINT;
 actor members%ROWTYPE;
 now_epoch BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 current_targets JSONB;
 expected JSONB;
 change JSONB;
 result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,now_epoch,'subscriptions:write');
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,now_epoch,'subscriptions:read'))
   OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,now_epoch,'recipes:read','recipes',asset))
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF target_kind NOT IN('template','script') OR target_version IS NULL
   OR NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id
     WHERE r.id=asset AND r.owner_id=actor.id AND r.kind=target_kind AND v.version=target_version)
 THEN RETURN jsonb_build_object('error','not_found'); END IF;

 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'status',s.status,'revision',s.revision) ORDER BY s.id),'[]'::JSONB)
 INTO current_targets
 FROM subscriptions s
 WHERE s.owner_id=actor.id AND CASE WHEN target_kind='script'
   THEN s.script_recipe_id=asset AND s.script_version<>target_version
   ELSE s.template_recipe_id=asset AND s.template_version<>target_version END;

 IF EXISTS(SELECT 1 FROM jsonb_array_elements(current_targets) item
   WHERE NOT EXISTS(SELECT 1 FROM business_actor_v1(p,now_epoch,'subscriptions:read','subscriptions',item->>'id'))
     OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,now_epoch,'subscriptions:write','subscriptions',item->>'id')))
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action='subscription_recipe_targets' THEN RETURN jsonb_build_object('data',current_targets); END IF;
 IF p_action<>'subscription_apply_recipe' OR jsonb_typeof(p_input->'changes') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;

 SELECT COALESCE(jsonb_agg(jsonb_build_array(item->'id',item->'revision') ORDER BY item->>'id'),'[]'::JSONB)
 INTO expected FROM jsonb_array_elements(current_targets) item;
 IF expected IS DISTINCT FROM (SELECT COALESCE(jsonb_agg(jsonb_build_array(item->'id',item->'revision') ORDER BY item->>'id'),'[]'::JSONB)
   FROM jsonb_array_elements(p_input->'changes') item)
 THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;

 FOR change IN SELECT item FROM jsonb_array_elements(p_input->'changes') item ORDER BY item->>'id' LOOP
  IF change->'input'->target_kind->>'recipe_id' IS DISTINCT FROM asset
    OR (change->'input'->target_kind->>'version')::BIGINT IS DISTINCT FROM target_version
  THEN RAISE EXCEPTION 'invalid_input'; END IF;
  result:=subscription_v1('subscription_update',change||jsonb_build_object('principal',p),p_request_id);
  IF result ? 'error' THEN RAISE EXCEPTION '%',result->>'error'; END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('forbidden','not_found','invalid_input','revision_conflict','usage_content_limit')
 THEN RETURN jsonb_build_object('error',SQLERRM); END IF;
 RAISE;
END $fn$;

REVOKE ALL ON FUNCTION subscription_apply_recipe_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT EXECUTE ON FUNCTION subscription_apply_recipe_v1(TEXT,JSONB,TEXT) TO service_role;
 END IF;
END $roles$;
