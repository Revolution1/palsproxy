-- A download credential is never a mutation principal.
CREATE FUNCTION subscription_actor_v1(p JSONB) RETURNS SETOF members LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT m.* FROM members m JOIN subscriptions s ON s.owner_id=m.id
 WHERE p->>'kind'='subscription' AND m.id=p->>'id' AND m.status='active' AND s.id=p->>'subscription_id' AND s.revision=(p->>'subscription_revision')::INTEGER AND s.status='active'
 AND ((COALESCE(p->>'subscription_link_id','default')='default' AND s.default_link_status='active' AND s.token_hash=p->>'hash') OR EXISTS(SELECT 1 FROM subscription_links l WHERE l.id=p->>'subscription_link_id' AND l.subscription_id=s.id AND l.status='active' AND l.token_hash=p->>'hash')) FOR SHARE OF m,s;
$fn$;
CREATE FUNCTION subscription_delivery_identity_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;
BEGIN
 IF p_action='subscription_delivery_resolve' THEN
  SELECT to_jsonb(t) INTO result FROM (
   SELECT s.*,m.role AS owner_role,'default' AS subscription_link_id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.token_hash=p_input->>'hash' AND s.default_link_status='active' AND s.status='active' AND m.status='active'
   UNION ALL SELECT s.*,m.role AS owner_role,l.id AS subscription_link_id FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id JOIN members m ON m.id=s.owner_id WHERE l.token_hash=p_input->>'hash' AND l.status='active' AND s.status='active' AND m.status='active' LIMIT 1
  )t;RETURN jsonb_build_object('data',result);
 END IF;
 IF p->>'kind'='subscription_generation' THEN SELECT * INTO actor FROM generation_actor_v1(p);ELSE SELECT * INTO actor FROM subscription_actor_v1(p);END IF;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='subscription_delivery_template' THEN
  SELECT jsonb_build_object('content_ciphertext',v.content_ciphertext) INTO result FROM subscriptions s JOIN recipes r ON r.owner_id=s.owner_id AND r.id=p_input->>'recipe_id' JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=(p_input->>'version')::BIGINT
  WHERE s.id=p->>'subscription_id' AND ((p_input->>'kind'='template' AND s.template_recipe_id=r.id AND s.template_version=v.version) OR (p_input->>'kind'='script' AND s.script_recipe_id=r.id AND s.script_version=v.version));
  RETURN jsonb_build_object('data',result);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $fn$;
REVOKE ALL ON FUNCTION subscription_actor_v1(JSONB),subscription_delivery_identity_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION subscription_actor_v1(JSONB),subscription_delivery_identity_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION subscription_actor_v1(JSONB),subscription_delivery_identity_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;
