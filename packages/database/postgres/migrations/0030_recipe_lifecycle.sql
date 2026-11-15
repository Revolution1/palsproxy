CREATE TABLE recipe_deletion_guards(recipe_id TEXT PRIMARY KEY REFERENCES recipes(id));
CREATE FUNCTION recipe_version_immutable_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_OP='UPDATE' OR NOT EXISTS(SELECT 1 FROM recipe_deletion_guards WHERE recipe_id=OLD.recipe_id) OR EXISTS(SELECT 1 FROM subscriptions WHERE (template_recipe_id=OLD.recipe_id AND template_version=OLD.version) OR (script_recipe_id=OLD.recipe_id AND script_version=OLD.version)) OR EXISTS(SELECT 1 FROM recipe_shares WHERE recipe_id=OLD.recipe_id AND published_version=OLD.version) THEN RAISE EXCEPTION 'recipe_version_immutable'; END IF;
 RETURN OLD;
END $fn$;
CREATE TRIGGER recipe_versions_immutable BEFORE UPDATE OR DELETE ON recipe_versions FOR EACH ROW EXECUTE FUNCTION recipe_version_immutable_v1();
CREATE FUNCTION recipe_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;old recipes%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_version BIGINT:=(p_input->>'version')::BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_scope TEXT;
 v_count BIGINT;v_remaining BIGINT;v_published BIGINT;v_bound BOOLEAN;result JSONB;r JSONB:=p_input->'receipt';
BEGIN
 v_scope:=CASE WHEN p_action='recipe_deletion' AND p_input->>'scope'='recipes:read' THEN 'recipes:read' ELSE 'recipes:write' END;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,v_scope,CASE WHEN p_action<>'recipe_delete_receipt' THEN 'recipes' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='recipe_delete_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN k.id IS NULL OR NOT EXISTS(SELECT 1 FROM recipes a WHERE a.id=rc.resource_id) OR k.resource_policy::JSONB->'recipes'->'existing_ids' ? rc.resource_id THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='recipe';
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO old FROM recipes WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND OR (v_version IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipe_versions WHERE recipe_id=v_id AND version=v_version)) THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT count(*),MAX(version) FILTER(WHERE v_version IS NULL OR version<>v_version) INTO v_count,v_remaining FROM recipe_versions WHERE recipe_id=v_id;
 SELECT EXISTS(SELECT 1 FROM subscriptions WHERE (template_recipe_id=v_id AND (v_version IS NULL OR template_version=v_version)) OR (script_recipe_id=v_id AND (v_version IS NULL OR script_version=v_version))) INTO v_bound;
 SELECT published_version INTO v_published FROM recipe_shares WHERE recipe_id=v_id AND (v_version IS NULL OR published_version=v_version);
 IF p_action='recipe_deletion' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('id',v_id,'revision',old.revision,'version_count',v_count,'has_subscriptions',v_bound,'published_version',v_published,'remaining_version',v_remaining,'can_delete',NOT v_bound AND v_published IS NULL AND (v_version IS NULL OR v_count>1))||CASE WHEN v_version IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('version',v_version) END);
 END IF;
 IF p_action NOT IN('recipe_delete','recipe_delete_version') OR (p_action='recipe_delete_version') IS DISTINCT FROM (v_version IS NOT NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF old.revision IS DISTINCT FROM (p_input->>'revision')::BIGINT OR v_bound OR v_published IS NOT NULL OR (v_version IS NOT NULL AND (v_count<=1 OR old.revision>=9007199254740991)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF r->>'resource_kind' IS DISTINCT FROM 'recipe' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 INSERT INTO recipe_deletion_guards VALUES(v_id);
 IF v_version IS NULL THEN DELETE FROM recipe_shares WHERE recipe_id=v_id;END IF;
 DELETE FROM recipe_versions WHERE recipe_id=v_id AND (v_version IS NULL OR version=v_version);
 DELETE FROM recipe_deletion_guards WHERE recipe_id=v_id;
 IF v_version IS NULL THEN
  DELETE FROM recipes WHERE id=v_id;
  UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{recipes,existing_ids}',COALESCE((SELECT jsonb_agg(x.value) FROM jsonb_array_elements(resource_policy::JSONB->'recipes'->'existing_ids') x WHERE x.value<>to_jsonb(v_id)),'[]'::JSONB))::TEXT WHERE resource_policy::JSONB->'recipes'->'existing_ids' ? v_id;
 ELSE UPDATE recipes SET revision=revision+1,updated_at=p_input->>'updated_at' WHERE id=v_id;END IF;
 INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','recipe',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN v_version IS NULL THEN 'recipe.deleted' ELSE 'recipe.version_deleted' END,v_id,p_input->>'updated_at',p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION recipe_lifecycle_v1(TEXT,JSONB,TEXT),recipe_version_immutable_v1() FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION recipe_lifecycle_v1(TEXT,JSONB,TEXT),recipe_version_immutable_v1() FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,DELETE ON recipe_deletion_guards TO service_role;GRANT EXECUTE ON FUNCTION recipe_lifecycle_v1(TEXT,JSONB,TEXT),recipe_version_immutable_v1() TO service_role;END IF;
END $roles$;
