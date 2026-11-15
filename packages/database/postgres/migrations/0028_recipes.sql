CREATE TABLE recipes(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES members(id),name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),kind TEXT NOT NULL CHECK(kind IN('script','template')),revision BIGINT NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),last_version BIGINT NOT NULL DEFAULT 1 CHECK(last_version BETWEEN 1 AND 9007199254740991),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX recipes_owner ON recipes(owner_id,id);
CREATE TABLE recipe_versions(recipe_id TEXT NOT NULL REFERENCES recipes(id),version BIGINT NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),content_ciphertext TEXT NOT NULL CHECK(length(content_ciphertext) BETWEEN 60 AND 600000),created_at TEXT NOT NULL,PRIMARY KEY(recipe_id,version));
ALTER TABLE subscriptions ADD FOREIGN KEY(template_recipe_id,template_version) REFERENCES recipe_versions(recipe_id,version);
ALTER TABLE subscriptions ADD FOREIGN KEY(script_recipe_id,script_version) REFERENCES recipe_versions(recipe_id,version);
ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe'));
CREATE OR REPLACE FUNCTION stored_content_bytes_v1() RETURNS BIGINT LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT (SELECT COALESCE(sum(octet_length(sealed_nodes)),0) FROM source_snapshots)+COALESCE((SELECT sum(octet_length(sealed_url)+COALESCE(octet_length(sealed_headers),0)) FROM source_remote),0)+(SELECT COALESCE(sum(octet_length(spec_ciphertext)+COALESCE(octet_length(output_ciphertext),0)),0) FROM subscription_history)+(SELECT COALESCE(sum(octet_length(content_ciphertext)),0) FROM recipe_versions);
$fn$;
CREATE FUNCTION recipe_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;old recipes%ROWTYPE;cfg usage_policy%ROWTYPE;
 v_id TEXT:=p_input->>'id';r JSONB:=p_input->'receipt';result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=p_input->>'created_at';v_scope TEXT;v_limit INTEGER;
BEGIN
 v_scope:=CASE WHEN p_action IN('recipe_list','recipe_version','recipe_versions','recipe_dependencies') THEN CASE WHEN p_input->>'scope'='recipes:write' THEN 'recipes:write' ELSE 'recipes:read' END ELSE 'recipes:write' END;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,v_scope,CASE WHEN p_action IN('recipe_head','recipe_version','recipe_append','recipe_versions','recipe_dependencies') THEN 'recipes' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='recipe_clean_receipts' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='recipe' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='recipe_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM recipes a WHERE a.id=rc.resource_id AND a.owner_id=actor.id AND (k.id IS NULL OR k.resource_policy::JSONB->'recipes'->'existing_ids' ? a.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='recipe';RETURN jsonb_build_object('data',result);
 ELSIF p_action='recipe_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO result FROM (
   SELECT a.id,a.name,a.kind,a.revision,v.version,v.created_at,'stored' AS state,CASE WHEN k.id IS NULL OR k.scopes::JSONB ? 'subscriptions:read' THEN (SELECT COUNT(*) FROM subscriptions sub WHERE sub.owner_id=actor.id AND (sub.template_recipe_id=a.id OR sub.script_recipe_id=a.id) AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? sub.id)) ELSE NULL END AS subscription_count
   FROM recipes a JOIN recipe_versions v ON v.recipe_id=a.id AND v.version=(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=a.id) WHERE a.owner_id=actor.id AND a.id>COALESCE(p_input->>'cursor','') AND (p_input->>'kind' IS NULL OR a.kind=p_input->>'kind') AND (k.id IS NULL OR k.resource_policy::JSONB->'recipes'->'existing_ids' ? a.id) ORDER BY a.id LIMIT 51
  ) t;RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action<>'recipe_create' THEN
  SELECT * INTO old FROM recipes WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='recipe_versions' THEN
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.version DESC),'[]'::JSONB) INTO result FROM (
    SELECT old.id,old.name,old.kind,old.revision,v.version,v.created_at,'stored' AS state,
     CASE WHEN k.id IS NULL OR k.scopes::JSONB ? 'subscriptions:read' THEN (SELECT count(*) FROM subscriptions sub WHERE sub.owner_id=actor.id AND ((sub.template_recipe_id=v_id AND sub.template_version=v.version) OR (sub.script_recipe_id=v_id AND sub.script_version=v.version)) AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? sub.id)) ELSE NULL END AS subscription_count
    FROM recipe_versions v WHERE v.recipe_id=v_id AND ((p_input->>'cursor')::BIGINT=0 OR v.version<(p_input->>'cursor')::BIGINT) ORDER BY v.version DESC LIMIT 51
   ) t;
   RETURN jsonb_build_object('data',jsonb_build_object('rows',result,'latest',(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=v_id)));
  END IF;
  IF p_action='recipe_dependencies' THEN
   IF k.id IS NOT NULL AND NOT (k.scopes::JSONB ? 'subscriptions:read') THEN RETURN jsonb_build_object('error','forbidden');END IF;
   IF p_input->>'version' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipe_versions WHERE recipe_id=v_id AND version=(p_input->>'version')::BIGINT) THEN RETURN jsonb_build_object('error','not_found');END IF;
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO result FROM (
    SELECT sub.id,sub.name,sub.status,
     CASE WHEN sub.template_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.template_version=(p_input->>'version')::BIGINT) THEN sub.template_version ELSE NULL END AS template_version,
     CASE WHEN sub.script_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.script_version=(p_input->>'version')::BIGINT) THEN sub.script_version ELSE NULL END AS script_version
    FROM subscriptions sub WHERE sub.owner_id=actor.id AND sub.id>COALESCE(p_input->>'cursor','') AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? sub.id)
    AND ((sub.template_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.template_version=(p_input->>'version')::BIGINT)) OR (sub.script_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.script_version=(p_input->>'version')::BIGINT))) ORDER BY sub.id LIMIT 51
   ) t; RETURN jsonb_build_object('data',result);
  END IF;
  IF p_action='recipe_head' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
  IF p_action='recipe_version' THEN
   SELECT jsonb_build_object('id',old.id,'name',old.name,'kind',old.kind,'revision',old.revision,'last_version',old.last_version,'version',v.version,'created_at',v.created_at,'content_ciphertext',v.content_ciphertext,'latest_version',(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=v_id),'previous_version',(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=v_id AND version<v.version),'next_version',(SELECT MIN(version) FROM recipe_versions WHERE recipe_id=v_id AND version>v.version)) INTO result FROM recipe_versions v WHERE v.recipe_id=v_id AND v.version=(p_input->>'version')::BIGINT;
   IF result IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;RETURN jsonb_build_object('data',result);
  END IF;
 END IF;
 IF p_action NOT IN('recipe_create','recipe_append') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF r->>'resource_kind' IS DISTINCT FROM 'recipe' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 IF p_action='recipe_create' THEN
  IF k.id IS NOT NULL AND (NOT COALESCE((k.resource_policy::JSONB->'recipes'->>'allow_create')::BOOLEAN,FALSE) OR COALESCE(jsonb_array_length(k.resource_policy::JSONB->'recipes'->'existing_ids'),0)>=100) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_input->'copy_check' IS NOT NULL THEN
   PERFORM 1 FROM business_actor_v1(p,v_now,'recipes:read','recipes',p_input->'copy_check'->>'id');
   IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
   PERFORM 1 FROM recipe_shares sh JOIN recipes a ON a.id=sh.recipe_id JOIN members m ON m.id=a.owner_id WHERE sh.recipe_id=p_input->'copy_check'->>'id' AND sh.revision=(p_input->'copy_check'->>'revision')::BIGINT AND sh.published_version=(p_input->'copy_check'->>'version')::BIGINT AND m.status='active' FOR SHARE OF sh,a,m;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  INSERT INTO recipes(id,owner_id,name,kind,created_at,updated_at) VALUES(v_id,actor.id,p_input->>'name',p_input->>'kind',v_time,v_time);
  IF k.id IS NOT NULL THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{recipes,existing_ids}',COALESCE(resource_policy::JSONB->'recipes'->'existing_ids','[]'::JSONB)||jsonb_build_array(v_id))::TEXT WHERE id=k.id;END IF;
 ELSE
  IF old.revision IS DISTINCT FROM (p_input->>'revision')::BIGINT OR old.last_version>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE recipes SET revision=revision+1,last_version=last_version+1,updated_at=v_time WHERE id=v_id;
 END IF;
 INSERT INTO recipe_versions SELECT id,last_version,p_input->>'ciphertext',v_time FROM recipes WHERE id=v_id;
 IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','recipe',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='recipe_create' THEN 'recipe.created' ELSE 'recipe.version_uploaded' END,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN IF SQLERRM='usage_content_limit' THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;
REVOKE ALL ON FUNCTION recipe_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION recipe_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON recipes,recipe_versions TO service_role;GRANT EXECUTE ON FUNCTION recipe_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
