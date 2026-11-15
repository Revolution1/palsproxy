ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe','subscription_restore','subscription_link'));
CREATE FUNCTION subscription_links_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;parent subscriptions%ROWTYPE;link subscription_links%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_link TEXT:=p_input->>'link_id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=p_input->>'updated_at';result JSONB;r JSONB:=p_input->'receipt';v_action TEXT;v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='subscription_links_list' THEN 'subscriptions:read' ELSE 'subscriptions:links' END,CASE WHEN p_action NOT IN('subscription_links_receipt','subscription_links_clean') THEN 'subscriptions' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='subscription_links_clean' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='subscription_link' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p_action='subscription_links_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id WHERE l.id=rc.resource_id AND s.owner_id=actor.id AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='subscription_link';
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO parent FROM subscriptions WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='subscription_links_get' THEN SELECT to_jsonb(l) INTO result FROM subscription_links l WHERE l.subscription_id=v_id AND l.id=v_link;RETURN jsonb_build_object('data',result);END IF;
 IF parent.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='subscription_links_verify' THEN RETURN jsonb_build_object('data',NULL);END IF;
 IF p_action='subscription_links_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id),'[]'::JSONB) INTO result FROM (SELECT id,label,status,created_at,last_download_at FROM subscription_links WHERE subscription_id=v_id ORDER BY created_at,id LIMIT 49)t;
  RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action='subscription_links_create' THEN
  IF (SELECT count(*) FROM subscription_links WHERE subscription_id=v_id)>=49 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r->>'resource_kind' IS DISTINCT FROM 'subscription_link' OR r->>'resource_id' IS DISTINCT FROM v_link THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO subscription_links(id,subscription_id,label,status,token_hash,sealed_token,created_at,updated_at) VALUES(v_link,v_id,p_input->>'label','active',p_input->>'hash',p_input->>'sealed',v_time,v_time);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_link',v_link,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  v_action:='link_created';
 ELSE
  IF v_link<>'default' THEN SELECT * INTO link FROM subscription_links WHERE subscription_id=v_id AND id=v_link FOR UPDATE;IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;END IF;
  CASE p_action
   WHEN 'subscription_links_rename' THEN
    IF v_link='default' THEN UPDATE subscriptions SET default_link_label=p_input->>'label' WHERE id=v_id;ELSE UPDATE subscription_links SET label=p_input->>'label',updated_at=v_time WHERE id=v_link;END IF;v_action:='link_renamed';
   WHEN 'subscription_links_status' THEN
    IF v_link='default' THEN UPDATE subscriptions SET default_link_status=p_input->>'status' WHERE id=v_id;ELSE UPDATE subscription_links SET status=p_input->>'status',updated_at=v_time WHERE id=v_link;END IF;v_action:='link_status_changed';
   WHEN 'subscription_links_rotate' THEN
    IF v_link='default' THEN UPDATE subscriptions SET token_hash=p_input->>'hash',sealed_token=p_input->>'sealed' WHERE id=v_id;ELSE UPDATE subscription_links SET token_hash=p_input->>'hash',sealed_token=p_input->>'sealed',updated_at=v_time WHERE id=v_link;END IF;v_action:='link_rotated';
   ELSE RETURN jsonb_build_object('error','invalid_input');
  END CASE;
 END IF;
 UPDATE subscriptions SET revision=revision+1,updated_at=v_time WHERE id=v_id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||v_action,CASE WHEN v_link='default' THEN v_id ELSE v_link END,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION subscription_links_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION subscription_links_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION subscription_links_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
