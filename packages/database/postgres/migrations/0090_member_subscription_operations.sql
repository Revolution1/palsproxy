-- A live session or Key acts for its active member. Subscription ownership,
-- current source visibility, pinned recipes, delivery credentials and revisions
-- are checked inside each transaction before returning data or committing a write.
CREATE OR REPLACE FUNCTION subscription_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;cfg usage_policy%ROWTYPE;old subscriptions%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 result JSONB; r JSONB:=p_input->'receipt'; rowdata JSONB:=p_input->'row';input JSONB:=p_input->'input';checks JSONB:=p_input->'checks';item JSONB;v_action TEXT;v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='subscription_clean_receipts' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('subscription','subscription_restore') AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='subscription_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id AND (rc.resource_kind='subscription_restore' OR (s.revision=1 AND s.status='active'))) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind IN('subscription','subscription_restore');
  RETURN jsonb_build_object('data',result);
 ELSIF p_action IN('subscription_list','subscription_read') THEN
  WITH selected AS MATERIALIZED(SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE s.owner_id=actor.id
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
  IF p_action='subscription_assert_link' THEN RETURN jsonb_build_object('data',NULL);END IF;
 END IF;
 IF p_action IN('subscription_create','subscription_update') OR (p_action='subscription_history_assert' AND checks IS NOT NULL) THEN
  IF checks IS NULL OR jsonb_typeof(checks->'sources') IS DISTINCT FROM 'array' OR (p_action<>'subscription_history_assert' AND jsonb_array_length(checks->'sources')=0) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'managed') LOOP
   IF NOT managed_source_current_v1(p,item,NULL,TRUE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'recipes') LOOP
   IF NOT EXISTS(SELECT 1 FROM recipes a JOIN recipe_versions v ON v.recipe_id=a.id WHERE a.id=item->>'recipe_id' AND a.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF a,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT j.value FROM (VALUES (CASE WHEN p_action='subscription_create' THEN rowdata->>'template_recipe_id' ELSE input->'template'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'template_version' ELSE input->'template'->>'version' END,FALSE),(CASE WHEN p_action='subscription_create' THEN rowdata->>'script_recipe_id' ELSE input->'script'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'script_version' ELSE input->'script'->>'version' END,TRUE)) AS b(id,version,script) CROSS JOIN LATERAL (SELECT jsonb_build_object('id',b.id,'version',b.version,'script',b.script) AS value) j WHERE b.id IS NOT NULL LOOP
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'recipes') c WHERE c->>'recipe_id'=item->>'id' AND c->>'version'=item->>'version') OR ((item->>'script')::BOOLEAN AND NOT EXISTS(SELECT 1 FROM recipes WHERE id=item->>'id' AND kind='script')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,NULL) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN p_action='subscription_create' THEN (rowdata->>'inputs')::JSONB ELSE input->'inputs' END) i WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'sources') c WHERE c->>'id'=i->>'source_id')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  -- A clone is bound to the original subscription and the revision the member read.
  IF checks->'readSubscription' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=checks->'readSubscription'->>'id' AND owner_id=actor.id AND revision=(checks->'readSubscription'->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 END IF;
 IF p_action='subscription_history_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
 CASE p_action
 WHEN 'subscription_create' THEN
  IF rowdata->>'owner_id' IS DISTINCT FROM actor.id OR rowdata->>'id' IS DISTINCT FROM v_id OR r->>'resource_kind' IS DISTINCT FROM 'subscription' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT COUNT(*) FROM subscriptions WHERE owner_id=actor.id)>=cfg.subscriptions_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  INSERT INTO subscriptions(id,owner_id,name,inputs,target,token_hash,sealed_token,created_at,updated_at,base_node_count,base_generated_at,template_recipe_id,template_version,script_recipe_id,script_version,template_params,script_params) VALUES(v_id,actor.id,rowdata->>'name',rowdata->>'inputs',rowdata->>'target',rowdata->>'token_hash',rowdata->>'sealed_token',rowdata->>'created_at',rowdata->>'updated_at',(rowdata->>'base_node_count')::INTEGER,rowdata->>'base_generated_at',rowdata->>'template_recipe_id',(rowdata->>'template_version')::BIGINT,rowdata->>'script_recipe_id',(rowdata->>'script_version')::BIGINT,rowdata->>'template_params',rowdata->>'script_params');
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
  v_action:='deleted';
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

CREATE OR REPLACE FUNCTION subscription_links_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;parent subscriptions%ROWTYPE;link subscription_links%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_link TEXT:=p_input->>'link_id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=p_input->>'updated_at';result JSONB;r JSONB:=p_input->'receipt';v_action TEXT;v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='subscription_links_clean' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='subscription_link' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p_action='subscription_links_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscription_links l JOIN subscriptions s ON s.id=l.subscription_id WHERE l.id=rc.resource_id AND s.owner_id=actor.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='subscription_link';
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

CREATE OR REPLACE FUNCTION subscription_generation_request_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;parent subscriptions%ROWTYPE;r JSONB:=p_input->'receipt';result JSONB;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_limit INTEGER;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='generation_request_clean' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='subscription_generation' AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='generation_request_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind='subscription_generation';RETURN jsonb_build_object('data',result);
 ELSIF p_action<>'generation_request' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO parent FROM subscriptions WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF parent.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR parent.status<>'active' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF r->>'resource_kind' IS DISTINCT FROM 'subscription_generation' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 INSERT INTO subscription_generation_state(subscription_id,due_at,requested_at,requested_revision) VALUES(v_id,0,p_input->>'requested_at',parent.revision) ON CONFLICT(subscription_id) DO UPDATE SET due_at=0,requested_at=excluded.requested_at,requested_revision=excluded.requested_revision,lease_until=CASE WHEN subscription_generation_state.lease_revision=excluded.requested_revision THEN subscription_generation_state.lease_until ELSE 0 END,lease_token=CASE WHEN subscription_generation_state.lease_revision=excluded.requested_revision THEN subscription_generation_state.lease_token ELSE NULL END;
 INSERT INTO subscription_generation_requests(id,subscription_id,configuration_revision,created_at) VALUES(p_input->>'request_id',v_id,parent.revision,p_input->>'requested_at');
 INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_generation',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'request_id',actor.id,'subscription.generation_requested',v_id,p_input->>'requested_at',p_input->>'request_id');
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION subscription_source_updates_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action<>'subscription_source_updates' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF NOT EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=p_input->>'id' AND s.owner_id=actor.id AND s.revision=(p_input->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 WITH recent AS (
 SELECT j.ordinal AS sequence,j.id,j.source_id,s.name AS source_name,j.refresh_generation,j.state,j.finished_at,j.error_code,j.previous_snapshot_id,j.result_snapshot_id
 FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id
 WHERE j.state IN('succeeded','failed','cancelled') AND j.finished_at IS NOT NULL
 AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) x WHERE sub.id=p_input->>'id' AND sub.owner_id=actor.id AND x->>'source_id'=s.id)
 AND source_visible_v1(s,actor.id,NULL)
 AND ((p_input->>'time')::BIGINT=0 OR (j.finished_at,j.ordinal)<((p_input->>'time')::BIGINT,(p_input->>'key')::BIGINT))
 ORDER BY j.finished_at DESC,j.ordinal DESC LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.finished_at DESC,t.sequence DESC),'[]'::JSONB) INTO result FROM (
 SELECT r.sequence,r.id,r.source_id,r.source_name,r.refresh_generation,r.state,r.finished_at,r.error_code,a.safe_nodes::TEXT AS before_nodes,b.safe_nodes::TEXT AS after_nodes FROM recent r
 LEFT JOIN source_snapshots a ON a.id=r.previous_snapshot_id AND a.source_id=r.source_id LEFT JOIN source_snapshots b ON b.id=r.result_snapshot_id AND b.source_id=r.source_id
 )t;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION subscription_generation_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;cfg usage_policy%ROWTYPE;old subscription_generation_state%ROWTYPE;candidate RECORD;item JSONB;v_result JSONB:=p_input->'result';checks JSONB:=p_input->'checks';result JSONB:='[]';v_token TEXT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_day INTEGER:=floor(extract(epoch FROM clock_timestamp())/86400);v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_limit INTEGER;v_insert BOOLEAN;
BEGIN
 IF p_action='generation_read' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=p_input->>'id' AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.sequence DESC),'[]'::JSONB) INTO result FROM(SELECT sequence,configuration_revision,status,node_count,node_changes,error_code,created_at FROM subscription_generations WHERE subscription_id=p_input->>'id' AND sequence<COALESCE(NULLIF(p_input->>'cursor','')::BIGINT,9007199254740991) ORDER BY sequence DESC LIMIT 51)t;
  RETURN jsonb_build_object('data',jsonb_build_object('items',result,'state',(SELECT jsonb_build_object('status',status,'checked_revision',checked_revision,'checked_at',checked_at,'last_success_at',last_success_at,'lease_until',lease_until,'lease_revision',lease_revision,'requested_at',requested_at,'requested_revision',requested_revision) FROM subscription_generation_state WHERE subscription_id=p_input->>'id')));
 END IF;
 IF p_action='generation_initialize' THEN
  INSERT INTO subscription_generation_state(subscription_id) SELECT s.id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.status='active' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM subscription_generation_state g WHERE g.subscription_id=s.id) ORDER BY s.id LIMIT 100 ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='generation_claim' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 5 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
  FOR candidate IN SELECT s.id,s.owner_id,s.revision,m.role FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id WHERE g.due_at<=v_now AND g.lease_until<=v_now AND s.status='active' AND m.status='active' AND (p_input->>'requested_id' IS NULL OR s.id=p_input->>'requested_id') AND (NOT COALESCE((p_input->>'requested_only')::BOOLEAN,FALSE) AND p_input->>'requested_id' IS NULL OR (g.requested_at IS NOT NULL AND g.requested_revision=s.revision)) ORDER BY g.due_at,s.id LIMIT v_limit FOR UPDATE OF g LOOP
   IF (SELECT count(*) FROM subscription_generation_state WHERE lease_until>v_now)>=cfg.concurrent_builds OR COALESCE((SELECT admitted FROM usage_daily WHERE day=v_day AND metric='builds'),0)>=cfg.daily_builds THEN EXIT;END IF;
   v_token:=gen_random_uuid()::TEXT;
   UPDATE subscription_generation_state SET lease_token=v_token,lease_revision=candidate.revision,lease_until=v_now+120 WHERE subscription_id=candidate.id;
   INSERT INTO usage_daily(day,metric,admitted) VALUES(v_day,'builds',1) ON CONFLICT(day,metric) DO UPDATE SET admitted=usage_daily.admitted+1;
   result:=result||jsonb_build_array(jsonb_build_object('kind','subscription_generation','id',candidate.owner_id,'role',candidate.role,'subscription_id',candidate.id,'subscription_revision',candidate.revision,'lease_token',v_token));
  END LOOP;RETURN jsonb_build_object('data',result);
 ELSIF p_action='generation_discard' THEN
  UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);
 END IF;
 IF p_action='generation_finish' THEN SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;END IF;
 SELECT * INTO actor FROM generation_actor_v1(p);
 IF NOT FOUND THEN
  IF p_action='generation_finish' THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  RETURN jsonb_build_object('error','revision_conflict');
 END IF;
 IF p_action='generation_snapshot' THEN SELECT to_jsonb(s) INTO result FROM subscriptions s WHERE id=p->>'subscription_id';RETURN jsonb_build_object('data',result);END IF;
 SELECT * INTO old FROM subscription_generation_state WHERE subscription_id=p->>'subscription_id' FOR UPDATE;
 IF p_action='generation_current' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
 IF p_action<>'generation_finish' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_result->>'status'='succeeded' THEN
  IF checks IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'managed') LOOP
   IF NOT managed_source_current_v1(p,item) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,NULL) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id) FOR SHARE) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=p->>'subscription_id' AND ((s.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.template_recipe_id AND r.owner_id=s.owner_id AND v.version=s.template_version)) OR (s.script_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.script_recipe_id AND r.owner_id=s.owner_id AND v.version=s.script_version)))) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
 END IF;
 v_insert:=old.requested_at IS NOT NULL OR old.checked_revision IS NULL OR old.status<>v_result->>'status' OR COALESCE(old.error_code,'')<>COALESCE(v_result->>'error_code','') OR (v_result->>'status'='succeeded' AND COALESCE(old.fingerprint,'')<>COALESCE(v_result->>'fingerprint',''));
 IF v_insert THEN
  INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,node_changes,error_code,created_at,task_id) VALUES(p->>'subscription_id',(p->>'subscription_revision')::INTEGER,v_result->>'status',(v_result->>'node_count')::INTEGER,NULLIF(v_result->'node_changes','null'::JSONB)::TEXT,v_result->>'error_code',v_time,p->>'lease_token');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,task_id,resource_revision) VALUES(p->>'lease_token',actor.id,CASE WHEN old.requested_at IS NOT NULL THEN 'subscription.generation_' ELSE 'subscription.automatic_generation_' END||(v_result->>'status'),p->>'subscription_id',v_time,v_result->>'error_code',p->>'lease_token',(p->>'subscription_revision')::INTEGER);
  UPDATE subscription_generation_requests SET generation_sequence=(SELECT sequence FROM subscription_generations WHERE task_id=p->>'lease_token') WHERE subscription_id=p->>'subscription_id' AND configuration_revision=(p->>'subscription_revision')::INTEGER AND generation_sequence IS NULL;
 END IF;
 UPDATE subscription_generation_state SET checked_revision=(p->>'subscription_revision')::INTEGER,checked_at=v_time,status=v_result->>'status',error_code=v_result->>'error_code',node_count=(v_result->>'node_count')::INTEGER,fingerprint=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'fingerprint' ELSE fingerprint END,output_ciphertext=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'output_ciphertext' ELSE output_ciphertext END,last_success_at=CASE WHEN v_result->>'status'='succeeded' THEN v_time ELSE last_success_at END,due_at=CASE WHEN v_result->>'error_code'='usage_budget_exceeded' THEN (v_day+1)*86400 ELSE v_now+300 END,lease_token=NULL,lease_revision=NULL,lease_until=0,requested_at=NULL,requested_revision=NULL WHERE subscription_id=p->>'subscription_id';
 IF v_result->>'status'='succeeded' AND COALESCE(octet_length(v_result->>'output_ciphertext'),0)>COALESCE(octet_length(old.output_ciphertext),0) AND stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 RETURN jsonb_build_object('data',TRUE);
EXCEPTION WHEN raise_exception THEN IF SQLERRM='usage_content_limit' THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_delivery_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_key TEXT;item JSONB;g source_limit_groups%ROWTYPE;v_now BIGINT:=(p_input->>'now')::BIGINT;v_revision INTEGER;
BEGIN
 IF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_input->'authorization' IS NOT NULL THEN
  -- Full configuration also requires the current member credential for this exact download.
  IF p->>'kind' IS DISTINCT FROM 'subscription'
   OR p->>'subscription_id' IS DISTINCT FROM p_input->'authorization'->>'subscription_id'
   OR (p->>'subscription_revision')::INTEGER IS DISTINCT FROM (p_input->'authorization'->>'revision')::INTEGER
   OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p_input->'authorization'->'principal',floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated') m WHERE m.id=actor.id)
  THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p->>'kind'='key' THEN v_key:=p->>'key_id';END IF;
 SELECT revision INTO v_revision FROM source_distribution_state WHERE id=1 FOR SHARE;
 IF jsonb_array_length(p_input->'sources')>jsonb_array_length(COALESCE(p_input->'managed','[]'::JSONB)) AND (v_revision IS DISTINCT FROM (p_input->'admission'->>'revision')::INTEGER OR EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'admission'->'groups') ORDER BY value->>'id' LOOP
  SELECT * INTO g FROM source_limit_groups WHERE id=item->>'id' FOR SHARE;
  IF NOT FOUND OR g.revision IS DISTINCT FROM (item->>'revision')::INTEGER OR g.owner_id IS DISTINCT FROM item->>'owner_id' OR (g.enabled=1) IS DISTINCT FROM (item->>'enabled')::BOOLEAN OR g.max_unique_ips IS DISTINCT FROM (item->>'max_unique_ips')::INTEGER OR g.window_seconds IS DISTINCT FROM (item->>'window_seconds')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 -- Metadata from excluded nodes can affect routing without counting as a node delivery.
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(p_input->'route_metadata_sources','[]'::jsonb)) LOOP
  PERFORM 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER
   AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,v_key)
   AND (p->>'kind'<>'subscription' OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::jsonb) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id)) FOR SHARE OF s;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 -- Validate all selected sources before recording any delivery facts.
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(p_input->'managed','[]'::JSONB)) guard_entry WHERE guard_entry.value->>'source_id'=item->>'id' AND guard_entry.value->>'source_revision'=item->>'revision') THEN
   IF NOT managed_source_current_v1(p,(SELECT value FROM jsonb_array_elements(p_input->'managed') WHERE value->>'source_id'=item->>'id')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   CONTINUE;
  END IF;
  PERFORM 1 FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.kind<>'managed' AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,v_key) AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'admission'->'groups') group_item WHERE group_item->>'id'=b.group_id)
   AND (p->>'kind'<>'subscription' OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id)) FOR SHARE OF s,b;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count)
 SELECT value->>'id',actor.id,v_now,v_now,1 FROM jsonb_array_elements(p_input->'sources')
 ON CONFLICT(source_id,member_id) DO UPDATE SET first_distributed_at=LEAST(source_usage_summaries.first_distributed_at,excluded.first_distributed_at),last_distributed_at=GREATEST(source_usage_summaries.last_distributed_at,excluded.last_distributed_at),distribution_count=source_usage_summaries.distribution_count+1;
 IF p->>'kind'='subscription' THEN
  IF COALESCE(p->>'subscription_link_id','default')='default' THEN UPDATE subscriptions SET default_link_last_download_at=GREATEST(COALESCE(default_link_last_download_at,0),v_now) WHERE id=p->>'subscription_id';
  ELSE UPDATE subscription_links SET last_download_at=GREATEST(COALESCE(last_download_at,0),v_now) WHERE id=p->>'subscription_link_id' AND subscription_id=p->>'subscription_id';END IF;
 END IF;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
