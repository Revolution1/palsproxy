ALTER TABLE subscriptions ADD COLUMN routing TEXT
  CHECK (routing IS NULL OR jsonb_typeof(routing::jsonb) = 'object');
-- Keep routing within the existing subscription revision and authorization transaction.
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
  INSERT INTO subscriptions(id,owner_id,name,inputs,target,token_hash,sealed_token,created_at,updated_at,base_node_count,base_generated_at,template_recipe_id,template_version,script_recipe_id,script_version,template_params,script_params,routing) VALUES(v_id,actor.id,rowdata->>'name',rowdata->>'inputs',rowdata->>'target',rowdata->>'token_hash',rowdata->>'sealed_token',rowdata->>'created_at',rowdata->>'updated_at',(rowdata->>'base_node_count')::INTEGER,rowdata->>'base_generated_at',rowdata->>'template_recipe_id',(rowdata->>'template_version')::BIGINT,rowdata->>'script_recipe_id',(rowdata->>'script_version')::BIGINT,rowdata->>'template_params',rowdata->>'script_params',rowdata->>'routing');
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  v_action:='created';
 WHEN 'subscription_update' THEN
  UPDATE subscriptions SET name=input->>'name',inputs=(input->'inputs')::TEXT,routing=NULLIF(input->'routing','null'::JSONB)::TEXT,target=input->>'target',template_recipe_id=input->'template'->>'recipe_id',template_version=(input->'template'->>'version')::BIGINT,script_recipe_id=input->'script'->>'recipe_id',script_version=(input->'script'->>'version')::BIGINT,template_params=NULLIF(input->'template'->'params','null'::JSONB)::TEXT,script_params=NULLIF(input->'script'->'params','null'::JSONB)::TEXT,base_node_count=(p_input->'summary'->>'nodeCount')::INTEGER,base_generated_at=p_input->'summary'->>'generatedAt',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:=CASE WHEN r->>'resource_kind'='subscription_restore' THEN 'restored' ELSE 'updated' END;
  IF r IS NOT NULL THEN
   IF r->>'resource_kind' IS DISTINCT FROM 'subscription_restore' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_restore',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  END IF;
 WHEN 'subscription_remove' THEN
  DELETE FROM subscriptions WHERE id=v_id;
  v_action:='deleted';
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

CREATE OR REPLACE FUNCTION managed_source_v1(p_action TEXT,x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';actor members%ROWTYPE;s sources%ROWTYPE;result JSONB;
 member_preview BOOLEAN:=p_action='managed_source_snapshot' AND p->>'kind'='key' AND COALESCE((x->>'member_catalog')::BOOLEAN,FALSE);
BEGIN
 IF p_action='managed_source_assert' THEN
  IF NOT managed_source_current_v1(p,x->'expected',(x->>'now')::BIGINT) THEN RETURN jsonb_build_object('error','managed_source_changed');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF member_preview THEN SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSE SELECT * INTO actor FROM managed_source_actor_v1(p);END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO s FROM sources src WHERE src.id=x->>'id' AND src.kind='managed' AND src.status='active' AND NOT src.distribution_paused AND src.deleted_at IS NULL AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' AND NOT member_preview THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=src.id)) FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO result FROM(
 SELECT n.id AS node_id,n.name,n.machine_id,m.revision AS machine_revision,m.desired_revision,m.heartbeat::JSONB->>'observed_region' AS observed_region,v.revision,v.config_ciphertext,(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids
 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE b.source_id=s.id AND m.owner_id=s.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id) ORDER BY n.id LIMIT 101)row;
 IF jsonb_array_length(result)>100 THEN RETURN jsonb_build_object('error','node_configuration_unavailable');END IF;
 RETURN jsonb_build_object('data',jsonb_build_object('source',jsonb_build_object('id',s.id,'revision',s.revision),'nodes',result));
END $fn$;
