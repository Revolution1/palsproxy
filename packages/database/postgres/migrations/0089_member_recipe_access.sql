-- Recheck the credential and member in the same transaction as the asset,
-- its current source grants, and the member's affected subscriptions.
CREATE OR REPLACE FUNCTION recipe_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;old recipes%ROWTYPE;cfg usage_policy%ROWTYPE;
 v_id TEXT:=p_input->>'id';r JSONB:=p_input->'receipt';result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=p_input->>'created_at';v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='recipe_clean_receipts' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='recipe' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='recipe_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM recipes a WHERE a.id=rc.resource_id AND a.owner_id=actor.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='recipe';RETURN jsonb_build_object('data',result);
 ELSIF p_action='recipe_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO result FROM (
   SELECT a.id,a.name,a.kind,a.revision,v.version,v.created_at,'stored' AS state,(SELECT COUNT(*) FROM subscriptions sub WHERE sub.owner_id=actor.id AND (sub.template_recipe_id=a.id OR sub.script_recipe_id=a.id)) AS subscription_count
   FROM recipes a JOIN recipe_versions v ON v.recipe_id=a.id AND v.version=(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=a.id) WHERE a.owner_id=actor.id AND a.id>COALESCE(p_input->>'cursor','') AND (p_input->>'kind' IS NULL OR a.kind=p_input->>'kind') ORDER BY a.id LIMIT 51
  ) t;RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action<>'recipe_create' THEN
  SELECT * INTO old FROM recipes WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='recipe_versions' THEN
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.version DESC),'[]'::JSONB) INTO result FROM (
    SELECT old.id,old.name,old.kind,old.revision,v.version,v.created_at,'stored' AS state,
     (SELECT count(*) FROM subscriptions sub WHERE sub.owner_id=actor.id AND ((sub.template_recipe_id=v_id AND sub.template_version=v.version) OR (sub.script_recipe_id=v_id AND sub.script_version=v.version))) AS subscription_count
    FROM recipe_versions v WHERE v.recipe_id=v_id AND ((p_input->>'cursor')::BIGINT=0 OR v.version<(p_input->>'cursor')::BIGINT) ORDER BY v.version DESC LIMIT 51
   ) t;
   RETURN jsonb_build_object('data',jsonb_build_object('rows',result,'latest',(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=v_id)));
  END IF;
  IF p_action='recipe_dependencies' THEN
   IF p_input->>'version' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipe_versions WHERE recipe_id=v_id AND version=(p_input->>'version')::BIGINT) THEN RETURN jsonb_build_object('error','not_found');END IF;
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::JSONB) INTO result FROM (
    SELECT sub.id,sub.name,sub.status,
     CASE WHEN sub.template_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.template_version=(p_input->>'version')::BIGINT) THEN sub.template_version ELSE NULL END AS template_version,
     CASE WHEN sub.script_recipe_id=v_id AND (p_input->>'version' IS NULL OR sub.script_version=(p_input->>'version')::BIGINT) THEN sub.script_version ELSE NULL END AS script_version
    FROM subscriptions sub WHERE sub.owner_id=actor.id AND sub.id>COALESCE(p_input->>'cursor','')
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
  IF p_input->'copy_check' IS NOT NULL THEN
   PERFORM 1 FROM recipe_shares sh JOIN recipes a ON a.id=sh.recipe_id JOIN members m ON m.id=a.owner_id WHERE sh.recipe_id=p_input->'copy_check'->>'id' AND sh.revision=(p_input->'copy_check'->>'revision')::BIGINT AND sh.published_version=(p_input->'copy_check'->>'version')::BIGINT AND m.status='active' FOR SHARE OF sh,a,m;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  INSERT INTO recipes(id,owner_id,name,kind,created_at,updated_at) VALUES(v_id,actor.id,p_input->>'name',p_input->>'kind',v_time,v_time);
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

CREATE OR REPLACE FUNCTION recipe_sharing_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));result JSONB;v_share recipe_shares%ROWTYPE;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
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
   SELECT r.id,r.name,r.kind,r.owner_id,m.display_name,s.revision AS share_revision,v.version,v.created_at FROM recipe_shares s JOIN recipes r ON r.id=s.recipe_id JOIN members m ON m.id=r.owner_id JOIN recipe_versions v ON v.recipe_id=r.id AND v.version=s.published_version WHERE m.status='active' AND r.id>COALESCE(p_input->>'cursor','') AND (p_input->>'kind' IS NULL OR r.kind=p_input->>'kind') ORDER BY r.id LIMIT 51
  )t;RETURN jsonb_build_object('data',result);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $fn$;

CREATE OR REPLACE FUNCTION recipe_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;old recipes%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_version BIGINT:=(p_input->>'version')::BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_count BIGINT;v_remaining BIGINT;v_published BIGINT;v_bound BOOLEAN;result JSONB;r JSONB:=p_input->'receipt';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='recipe_delete_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN NOT EXISTS(SELECT 1 FROM recipes a WHERE a.id=rc.resource_id AND a.owner_id<>actor.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='recipe';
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
 ELSE UPDATE recipes SET revision=revision+1,updated_at=p_input->>'updated_at' WHERE id=v_id;END IF;
 INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','recipe',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN v_version IS NULL THEN 'recipe.deleted' ELSE 'recipe.version_deleted' END,v_id,p_input->>'updated_at',p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION recipe_preview_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;item JSONB;assets JSONB:='[]';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'managed') LOOP
  IF NOT managed_source_current_v1(p,item,NULL,TRUE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 IF p_input->>'id' IS NOT NULL THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->>'id','version',p_input->'version'));END IF;
 IF p_input->'script' IS NOT NULL AND p_input->'script'<>'null'::JSONB THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->'script'->>'recipe_id','version',p_input->'script'->'version'));END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(assets) LOOP
  IF NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=item->>'id' AND r.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF r,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,NULL) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION subscription_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;cfg usage_policy%ROWTYPE;old subscriptions%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_scope TEXT; result JSONB; r JSONB:=p_input->'receipt'; rowdata JSONB:=p_input->'row';input JSONB:=p_input->'input';checks JSONB:=p_input->'checks';item JSONB;v_action TEXT;v_limit INTEGER;
 -- Ordinary saves and recipe application use current member access. Clone
 -- and restore retain separate authorization for the original subscription.
 member_save BOOLEAN:=checks IS NOT NULL AND NOT (checks ? 'readSubscription') AND
   (p_action='subscription_create' OR (p_action='subscription_update' AND r IS NULL AND COALESCE((p_input->>'member_update')::BOOLEAN,FALSE)));
 -- A current redacted preview returns no saved history or link credentials.
 member_preview BOOLEAN:=p_action='subscription_history_assert' AND checks IS NOT NULL
   AND COALESCE((p_input->>'member_preview')::BOOLEAN,FALSE)
   AND NOT COALESCE((p_input->>'writing')::BOOLEAN,FALSE);
 member_access BOOLEAN:=member_save OR member_preview OR p_action IN('subscription_list','subscription_status','subscription_record','subscription_remove','subscription_rotate')
   OR (p_action IN('subscription_read','subscription_assert_link') AND COALESCE((p_input->>'member_read')::BOOLEAN,FALSE))
   OR (p_action='subscription_history_latest' AND COALESCE((p_input->>'member_update')::BOOLEAN,FALSE))
   OR (p_action='subscription_failure_record' AND p_input->>'action'='update')
   OR (p_action IN('subscription_receipt','subscription_clean_receipts') AND COALESCE((p_input->>'member_create')::BOOLEAN,FALSE));
BEGIN
 v_scope:=CASE WHEN member_access THEN 'authenticated' WHEN p_action IN('subscription_list','subscription_read','subscription_history_read','subscription_history_assert','subscription_failures') THEN 'subscriptions:read' WHEN p_action IN('subscription_assert_link','subscription_rotate') THEN 'subscriptions:links' WHEN p_action='subscription_owned' THEN 'authenticated' ELSE 'subscriptions:write' END;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,v_scope,CASE WHEN NOT member_access AND p_action NOT IN('subscription_create','subscription_receipt','subscription_clean_receipts') THEN 'subscriptions' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' AND NOT member_access THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='subscription_clean_receipts' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('subscription','subscription_restore') AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='subscription_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id AND (rc.resource_kind='subscription_restore' OR (s.revision=1 AND s.status='active')) AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind IN('subscription','subscription_restore') AND (NOT member_access OR rc.resource_kind='subscription');
  RETURN jsonb_build_object('data',result);
 ELSIF p_action IN('subscription_list','subscription_read') THEN
  WITH selected AS MATERIALIZED(SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE s.owner_id=actor.id AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)
   AND (v_id IS NULL OR s.id=v_id) AND (COALESCE(p_input->'filters'->>'q','')='' OR strpos(lower(s.name COLLATE "C"),lower((p_input->'filters'->>'q') COLLATE "C"))>0)
   AND (p_input->'filters'->>'status' IS NULL OR s.status=p_input->'filters'->>'status') AND (p_input->'filters'->>'target' IS NULL OR s.target=p_input->'filters'->>'target'))
  SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM (SELECT * FROM selected WHERE id>COALESCE(p_input->>'cursor','') ORDER BY id LIMIT 51)t),'[]'::JSONB),'total',(SELECT COUNT(*) FROM selected)) INTO result;
  RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action<>'subscription_create' THEN
  SELECT * INTO old FROM subscriptions WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='subscription_owned' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
  IF p_action='subscription_history_latest' THEN SELECT to_jsonb(h) INTO result FROM subscription_history h WHERE subscription_id=v_id AND owner_id=actor.id ORDER BY revision DESC LIMIT 1;RETURN jsonb_build_object('data',result);END IF;
  IF p_action='subscription_failure_record' THEN
   IF p_input->>'action' NOT IN('update','restore') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||(p_input->>'action')||'_failed',v_id,v_time,p_input->>'code',p_request_id);
   RETURN jsonb_build_object('data',NULL);
  END IF;
  IF p_action='subscription_failures' THEN
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id DESC),'[]'::JSONB) INTO result FROM (
    SELECT id,actor_id,action,created_at,error_code FROM audit_events WHERE resource_id=v_id AND actor_id=actor.id AND action IN('subscription.update_failed','subscription.restore_failed') AND (COALESCE(p_input->>'cursor','')='' OR (created_at,id)<(SELECT a.created_at,a.id FROM audit_events a WHERE a.id=p_input->>'cursor' AND a.resource_id=v_id AND a.actor_id=actor.id)) ORDER BY created_at DESC,id DESC LIMIT 51
   )t;RETURN jsonb_build_object('data',result);
  END IF;
  IF old.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='subscription_history_read' THEN
   SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.revision DESC) FROM (SELECT * FROM subscription_history h WHERE h.subscription_id=v_id AND h.owner_id=actor.id AND (CASE WHEN p_input->>'history_id' IS NOT NULL THEN h.id=p_input->>'history_id' ELSE h.revision<COALESCE(NULLIF(p_input->>'cursor','')::BIGINT,9007199254740991) END) ORDER BY h.revision DESC LIMIT 51)t),'[]'::JSONB),'configurationRevision',(SELECT MAX(revision) FROM subscription_history WHERE subscription_id=v_id AND owner_id=actor.id)) INTO result;
   RETURN jsonb_build_object('data',result);
  END IF;
  IF p_action='subscription_history_assert' AND COALESCE((p_input->>'writing')::BOOLEAN,FALSE) AND NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'subscriptions:write','subscriptions',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='subscription_assert_link' THEN RETURN jsonb_build_object('data',NULL);END IF;
 END IF;
 IF p_action IN('subscription_create','subscription_update') OR (p_action='subscription_history_assert' AND checks IS NOT NULL) THEN
  IF checks IS NULL OR jsonb_typeof(checks->'sources')<>'array' OR (p_action<>'subscription_history_assert' AND jsonb_array_length(checks->'sources')=0) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'managed') LOOP
   IF NOT managed_source_current_v1(p,item,NULL,member_save OR member_preview) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'recipes') LOOP
   IF NOT EXISTS(SELECT 1 FROM recipes a JOIN recipe_versions v ON v.recipe_id=a.id WHERE a.id=item->>'recipe_id' AND a.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF a,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT j.value FROM (VALUES (CASE WHEN p_action='subscription_create' THEN rowdata->>'template_recipe_id' ELSE input->'template'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'template_version' ELSE input->'template'->>'version' END,FALSE),(CASE WHEN p_action='subscription_create' THEN rowdata->>'script_recipe_id' ELSE input->'script'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'script_version' ELSE input->'script'->>'version' END,TRUE)) AS b(id,version,script) CROSS JOIN LATERAL (SELECT jsonb_build_object('id',b.id,'version',b.version,'script',b.script) AS value) j WHERE b.id IS NOT NULL LOOP
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'recipes') c WHERE c->>'recipe_id'=item->>'id' AND c->>'version'=item->>'version') OR ((item->>'script')::BOOLEAN AND NOT EXISTS(SELECT 1 FROM recipes WHERE id=item->>'id' AND kind='script')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END LOOP;
  IF NOT (member_save OR member_preview) AND jsonb_array_length(checks->'sources')>0 AND NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,k.id) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN p_action='subscription_create' THEN (rowdata->>'inputs')::JSONB ELSE input->'inputs' END) i WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'sources') c WHERE c->>'id'=i->>'source_id')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF checks->'readSubscription' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'subscriptions:read','subscriptions',checks->'readSubscription'->>'id')) OR NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=checks->'readSubscription'->>'id' AND owner_id=actor.id AND revision=(checks->'readSubscription'->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 END IF;
 IF p_action='subscription_history_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
 CASE p_action
 WHEN 'subscription_create' THEN
  IF rowdata->>'owner_id' IS DISTINCT FROM actor.id OR rowdata->>'id' IS DISTINCT FROM v_id OR r->>'resource_kind' IS DISTINCT FROM 'subscription' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT COUNT(*) FROM subscriptions WHERE owner_id=actor.id)>=cfg.subscriptions_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF k.id IS NOT NULL AND (NOT COALESCE((k.resource_policy::JSONB->'subscriptions'->>'allow_create')::BOOLEAN,FALSE) OR COALESCE(jsonb_array_length(k.resource_policy::JSONB->'subscriptions'->'existing_ids'),0)>=100) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  INSERT INTO subscriptions(id,owner_id,name,inputs,target,token_hash,sealed_token,created_at,updated_at,base_node_count,base_generated_at,template_recipe_id,template_version,script_recipe_id,script_version,template_params,script_params) VALUES(v_id,actor.id,rowdata->>'name',rowdata->>'inputs',rowdata->>'target',rowdata->>'token_hash',rowdata->>'sealed_token',rowdata->>'created_at',rowdata->>'updated_at',(rowdata->>'base_node_count')::INTEGER,rowdata->>'base_generated_at',rowdata->>'template_recipe_id',(rowdata->>'template_version')::BIGINT,rowdata->>'script_recipe_id',(rowdata->>'script_version')::BIGINT,rowdata->>'template_params',rowdata->>'script_params');
  IF k.id IS NOT NULL THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{subscriptions,existing_ids}',COALESCE(resource_policy::JSONB->'subscriptions'->'existing_ids','[]'::JSONB)||jsonb_build_array(v_id))::TEXT WHERE id=k.id;END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  v_action:='created';
 WHEN 'subscription_update' THEN
  UPDATE subscriptions SET name=input->>'name',inputs=(input->'inputs')::TEXT,target=input->>'target',template_recipe_id=input->'template'->>'recipe_id',template_version=(input->'template'->>'version')::BIGINT,script_recipe_id=input->'script'->>'recipe_id',script_version=(input->'script'->>'version')::BIGINT,template_params=NULLIF(input->'template'->'params','null'::JSONB)::TEXT,script_params=NULLIF(input->'script'->'params','null'::JSONB)::TEXT,base_node_count=(p_input->'summary'->>'nodeCount')::INTEGER,base_generated_at=p_input->'summary'->>'generatedAt',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:=CASE WHEN r->>'resource_kind'='subscription_restore' THEN 'restored' ELSE 'updated' END;
  IF r IS NOT NULL THEN
   IF r->>'resource_kind' IS DISTINCT FROM 'subscription_restore' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_restore',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  END IF;
 WHEN 'subscription_remove' THEN
  DELETE FROM subscriptions WHERE id=v_id;
  UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{subscriptions,existing_ids}',COALESCE((SELECT jsonb_agg(value) FROM jsonb_array_elements(resource_policy::JSONB->'subscriptions'->'existing_ids') WHERE value<>to_jsonb(v_id)),'[]'::JSONB))::TEXT WHERE member_id=actor.id AND resource_policy::JSONB->'subscriptions'->'existing_ids' ? v_id;v_action:='deleted';
 WHEN 'subscription_record' THEN UPDATE subscriptions SET record=p_input->>'record',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='record_updated';
 WHEN 'subscription_status' THEN UPDATE subscriptions SET status=p_input->>'status',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='status_changed';
 WHEN 'subscription_rotate' THEN UPDATE subscriptions SET token_hash=p_input->>'hash',sealed_token=p_input->>'sealed',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='link_rotated';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(p_input->'history','[]'::JSONB)) LOOP
  IF item->>'subscription_id' IS DISTINCT FROM v_id OR item->>'owner_id' IS DISTINCT FROM actor.id THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF item->>'action'<>'baseline' OR NOT EXISTS(SELECT 1 FROM subscription_history WHERE subscription_id=v_id) THEN
   INSERT INTO subscription_history(id,subscription_id,owner_id,actor_id,action,revision,created_at,node_count,spec_ciphertext,restored_from,output_ciphertext,node_changes) VALUES(item->>'id',v_id,actor.id,item->>'actor_id',item->>'action',(item->>'revision')::INTEGER,item->>'created_at',(item->>'node_count')::INTEGER,item->>'spec_ciphertext',item->>'restored_from',item->>'output_ciphertext',item->>'node_changes');
  END IF;
 END LOOP;
 IF p_action IN('subscription_create','subscription_update') AND stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||v_action,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION subscription_apply_recipe_v1(p_action TEXT, p_input JSONB, p_request_id TEXT DEFAULT NULL)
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
 SELECT * INTO actor FROM business_actor_v1(p,now_epoch,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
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
  result:=subscription_v1('subscription_update',change||jsonb_build_object('principal',p,'member_update',TRUE),p_request_id);
  IF result ? 'error' THEN RAISE EXCEPTION '%',result->>'error'; END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('forbidden','not_found','invalid_input','revision_conflict','usage_content_limit')
 THEN RETURN jsonb_build_object('error',SQLERRM); END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION audit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;f JSONB:=p_input->'filters';actor members%ROWTYPE;result JSONB;admin BOOLEAN:=p_action='audit_admin';key_policy JSONB;key_scopes JSONB;
BEGIN
 IF p_action NOT IN('audit_admin','activity_personal') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN admin THEN 'site:manage' ELSE 'activity:read' END);
 IF NOT FOUND OR (admin AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT resource_policy::JSONB,scopes::JSONB INTO key_policy,key_scopes FROM api_keys WHERE token_hash=p->>'hash';END IF;
 WITH classified AS (
  SELECT e.*,CASE WHEN action LIKE '%.failed' OR action LIKE '%\_failed' ESCAPE '\' THEN 'failed' WHEN action='subscription.generation_requested' OR action LIKE '%.queued' OR action LIKE '%\_queued' ESCAPE '\' THEN 'queued' WHEN action LIKE '%.cancelled' OR action LIKE '%\_cancelled' ESCAPE '\' THEN 'cancelled' WHEN action LIKE '%.succeeded' OR action LIKE '%\_succeeded' ESCAPE '\' THEN 'succeeded' ELSE 'recorded' END AS result FROM audit_events e
 ),events AS MATERIALIZED (
  SELECT e.* FROM classified e WHERE (admin OR e.actor_id=actor.id)
  AND (f->>'object' IS NULL OR split_part(e.action,'.',1)=f->>'object') AND (f->>'resource_id' IS NULL OR e.resource_id=f->>'resource_id')
  AND (f->>'from' IS NULL OR e.created_at_order>=f->>'from') AND (f->>'to' IS NULL OR e.created_at_order<f->>'to')
  AND (NOT admin OR f->>'actor_id' IS NULL OR e.actor_id=f->>'actor_id') AND (NOT admin OR f->>'result' IS NULL OR e.result=f->>'result')
  AND (COALESCE(p_input->>'cursor','')='' OR (e.created_at_order,e.id)<(SELECT created_at_order,id FROM audit_events WHERE id=p_input->>'cursor' AND (admin OR actor_id=actor.id)))
  ORDER BY e.created_at_order DESC,e.id DESC LIMIT 51
 ),targets AS (
  -- Identity targets; business targets below reuse current authorization.
  SELECT e.id AS event_id,'member'::TEXT AS kind,m.id,m.display_name AS name FROM events e JOIN members m ON m.id=e.resource_id WHERE e.action LIKE 'member.%' AND m.status='active' AND (p->>'kind'='session' OR key_scopes ? 'members:read')
  UNION ALL SELECT e.id,'account',m.id,m.display_name FROM events e JOIN members m ON m.id=e.resource_id WHERE (e.action LIKE 'auth.%' OR e.action LIKE 'sessions.%') AND m.id=actor.id AND p->>'kind'='session'
  UNION ALL SELECT e.id,'api_key',k.id,k.name FROM events e JOIN api_keys k ON k.id=e.resource_id WHERE e.action LIKE 'api_key.%' AND k.member_id=actor.id AND p->>'kind'='session'
  UNION ALL SELECT e.id,'invitation',i.id,NULL::TEXT FROM events e JOIN invitations i ON i.id=e.resource_id WHERE e.action LIKE 'invitation.%' AND actor.role IN('owner','admin') AND (actor.role='owner' OR i.created_by=actor.id) AND (p->>'kind'='session' OR key_scopes ? 'invitations:manage')
  UNION ALL SELECT e.id,'site','instance',i.site_name FROM events e CROSS JOIN instance_state i WHERE (e.action LIKE 'site.%' OR e.action LIKE 'instance.%') AND i.id=1 AND actor.role IN('owner','admin') AND (p->>'kind'='session' OR key_scopes ? 'site:manage')
  UNION ALL SELECT e.id,'group',g.id,g.name FROM events e JOIN member_groups g ON g.id=e.resource_id WHERE e.action LIKE 'group.%' AND (g.status='active' OR actor.role IN('owner','admin')) AND (p->>'kind'='session' OR ((key_scopes ? 'groups:read') AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(key_policy->'groups'->'existing_ids') v WHERE v=g.id)))
 )
 SELECT COALESCE(jsonb_agg(CASE WHEN admin THEN jsonb_build_object('id',e.id,'actor_id',e.actor_id,'actor_name',m.display_name,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'request_id',e.request_id,'task_id',e.task_id,'resource_revision',e.resource_revision,'target',NULL) ELSE jsonb_build_object('id',e.id,'action',e.action,'resource_id',e.resource_id,'created_at',e.created_at_order,'result',e.result,'error_code',e.error_code,'target_kind',COALESCE(t.kind,gen.kind),'target_id',COALESCE(t.id,gen.id),'target_name',COALESCE(t.name,gen.name),'target_parent_id',gen.parent_id,'target_version',gen.version) END ORDER BY e.created_at_order DESC,e.id DESC),'[]'::JSONB) INTO result FROM events e LEFT JOIN members m ON m.id=e.actor_id LEFT JOIN targets t ON t.event_id=e.id LEFT JOIN LATERAL (
 SELECT CASE WHEN g.sequence IS NOT NULL THEN 'subscription_generation' ELSE 'subscription' END AS kind,s.id,s.name,g.sequence AS version,NULL::TEXT AS parent_id FROM subscriptions s
 LEFT JOIN subscription_generation_requests req ON req.id=e.id AND req.subscription_id=s.id
 LEFT JOIN subscription_generations g ON g.subscription_id=s.id AND (g.task_id=e.id OR g.sequence=req.generation_sequence)
 WHERE s.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.%' AND e.action NOT LIKE 'subscription.link_%'
 AND (p->>'kind'='session' OR ((key_scopes ? 'subscriptions:read') AND (key_policy->'subscriptions'->'existing_ids' ? s.id)))
 UNION ALL
 SELECT 'source',src.id,src.name,NULL::INTEGER,NULL::TEXT FROM sources src
 WHERE src.id=e.resource_id AND e.action LIKE 'source.%' AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 UNION ALL
 SELECT 'recipe',r.id,r.name,(SELECT MAX(version) FROM recipe_versions WHERE recipe_id=r.id),NULL::TEXT FROM recipes r
 WHERE r.id=e.resource_id AND r.owner_id=actor.id AND e.action LIKE 'recipe.%'
 UNION ALL
 SELECT 'subscription_link',l.id,l.label,NULL::INTEGER,s.id FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id
 WHERE l.id=e.resource_id AND s.owner_id=actor.id AND e.action LIKE 'subscription.link_%'
 AND (p->>'kind'='session' OR ((key_scopes ? 'subscriptions:read') AND (key_policy->'subscriptions'->'existing_ids' ? s.id)))
 )gen ON TRUE;
 RETURN jsonb_build_object('data',result);
END $fn$;
