CREATE TABLE recipe_shares(recipe_id TEXT PRIMARY KEY REFERENCES recipes(id),revision BIGINT NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),published_version BIGINT,updated_at TEXT NOT NULL,FOREIGN KEY(recipe_id,published_version) REFERENCES recipe_versions(recipe_id,version));
INSERT INTO recipe_shares(recipe_id,updated_at) SELECT id,updated_at FROM recipes;
CREATE FUNCTION recipe_share_initialize_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$ BEGIN INSERT INTO recipe_shares(recipe_id,updated_at) VALUES(NEW.id,NEW.created_at); RETURN NEW; END $fn$;
CREATE TRIGGER recipe_share_initialize AFTER INSERT ON recipes FOR EACH ROW EXECUTE FUNCTION recipe_share_initialize_v1();
CREATE INDEX recipe_shares_published ON recipe_shares(published_version,recipe_id);
CREATE FUNCTION recipe_sharing_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));result JSONB;v_share recipe_shares%ROWTYPE;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='recipe_share_set' THEN 'recipes:write' ELSE 'recipes:read' END,CASE WHEN p_action<>'recipe_shares' THEN 'recipes' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action IN('recipe_share_policy','recipe_share_set') THEN
  PERFORM 1 FROM recipes WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  SELECT * INTO v_share FROM recipe_shares WHERE recipe_id=v_id FOR UPDATE;
  IF p_action='recipe_share_policy' THEN RETURN jsonb_build_object('data',to_jsonb(v_share));END IF;
  IF v_share.revision IS DISTINCT FROM (p_input->>'revision')::BIGINT OR v_share.revision>=9007199254740991 OR (p_input->>'version' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipe_versions WHERE recipe_id=v_id AND version=(p_input->>'version')::BIGINT)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE recipe_shares SET published_version=(p_input->>'version')::BIGINT,revision=revision+1,updated_at=p_input->>'updated_at' WHERE recipe_id=v_id;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'recipe.sharing_updated',v_id,p_input->>'updated_at',p_request_id);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='recipe_share_read' THEN
  SELECT jsonb_build_object('id',r.id,'name',r.name,'kind',r.kind,'owner_id',r.owner_id,'display_name',m.display_name,'share_revision',s.revision,'version',v.version,'created_at',v.created_at,'content_ciphertext',v.content_ciphertext) INTO result FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=s.published_version WHERE r.id=v_id AND m.status='active';
  IF result IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='recipe_shares' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO result FROM (
   SELECT r.id,r.name,r.kind,r.owner_id,m.display_name,s.revision AS share_revision,v.version,v.created_at FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=s.published_version WHERE m.status='active' AND r.id>COALESCE(p_input->>'cursor','') AND (p_input->>'kind' IS NULL OR r.kind=p_input->>'kind') AND (k.id IS NULL OR k.resource_policy::JSONB->'recipes'->'existing_ids' ? r.id) ORDER BY r.id LIMIT 51
  )t;RETURN jsonb_build_object('data',result);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $fn$;
REVOKE ALL ON FUNCTION recipe_sharing_v1(TEXT,JSONB,TEXT),recipe_share_initialize_v1() FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION recipe_sharing_v1(TEXT,JSONB,TEXT),recipe_share_initialize_v1() FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON recipe_shares TO service_role;GRANT EXECUTE ON FUNCTION recipe_sharing_v1(TEXT,JSONB,TEXT),recipe_share_initialize_v1() TO service_role;END IF;
END $roles$;
