-- A grant belongs to a subscription, not a download URL. Keep historical
-- ownership for delayed accounting and for revocation after parent deletion.
CREATE TABLE subscription_node_access (
 access_id TEXT PRIMARY KEY,
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 source_id TEXT NOT NULL,
 subscription_id TEXT NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id),
 slot INTEGER NOT NULL CHECK(slot>=0),
 enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),
 retired INTEGER NOT NULL DEFAULT 0 CHECK(retired IN(0,1)),
 generation INTEGER NOT NULL DEFAULT 0,
 changed_revision BIGINT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX subscription_node_live ON subscription_node_access(subscription_id,node_id) WHERE retired=0;
CREATE UNIQUE INDEX subscription_node_slot ON subscription_node_access(node_id,slot) WHERE retired=0;
CREATE INDEX subscription_node_source ON subscription_node_access(source_id,member_id) WHERE retired=0;
CREATE INDEX subscription_node_history ON subscription_node_access(subscription_id,node_id);
CREATE INDEX subscription_node_owner ON subscription_node_access(member_id,subscription_id,node_id);

CREATE FUNCTION mark_subscription_access_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id=(SELECT machine_id FROM node_instances WHERE id=NEW.node_id)
 RETURNING desired_revision INTO NEW.changed_revision;
 RETURN NEW;
END $fn$;
CREATE TRIGGER subscription_access_change BEFORE INSERT OR UPDATE OF retired,enabled,generation ON subscription_node_access FOR EACH ROW EXECUTE FUNCTION mark_subscription_access_v1();

CREATE FUNCTION subscription_access_lifecycle_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_OP='DELETE' THEN
  UPDATE subscription_node_access SET enabled=0,retired=1 WHERE subscription_id=OLD.id AND retired=0;
  RETURN OLD;
 END IF;
 IF NEW.status<>OLD.status THEN
  UPDATE subscription_node_access SET enabled=(NEW.status='active')::int WHERE subscription_id=NEW.id AND retired=0;
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER subscription_access_lifecycle BEFORE DELETE OR UPDATE OF status ON subscriptions FOR EACH ROW EXECUTE FUNCTION subscription_access_lifecycle_v1();

CREATE VIEW authorized_subscription_access AS
 SELECT a.*,n.machine_id FROM subscription_node_access a JOIN subscriptions sub ON sub.id=a.subscription_id AND sub.owner_id=a.member_id
 JOIN node_instances n ON n.id=a.node_id
 JOIN source_managed_nodes b ON b.node_id=n.id AND b.source_id=a.source_id
 JOIN sources s ON s.id=b.source_id JOIN members u ON u.id=a.member_id AND u.status='active'
 JOIN machines m ON m.id=n.machine_id AND m.owner_id=s.owner_id
 WHERE a.retired=0 AND a.enabled=1 AND sub.status='active' AND sub.sealed_token<>'' AND n.archived_at IS NULL AND n.paused=0
 AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND source_visible_v1(s,u.id,NULL);

-- Persist withdrawal before another grant can be made between Agent polls.
CREATE FUNCTION withdraw_subscription_access_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_TABLE_NAME='sources' THEN
  UPDATE subscription_node_access a SET generation=generation+1
   FROM sources s WHERE s.id=NEW.id AND a.source_id=s.id AND a.retired=0 AND a.member_id<>s.owner_id
    AND NOT source_visible_v1(s,a.member_id,NULL);
 ELSE
  UPDATE subscription_node_access SET generation=generation+1 WHERE member_id=NEW.id AND retired=0;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION withdraw_subscription_access_v1() FROM PUBLIC;
CREATE TRIGGER subscription_source_withdraw AFTER UPDATE OF visibility,sharing,status ON sources FOR EACH ROW
 WHEN (NEW.kind='managed' AND (NEW.sharing<>OLD.sharing OR NEW.visibility<>OLD.visibility OR NEW.status<>OLD.status))
 EXECUTE FUNCTION withdraw_subscription_access_v1();
CREATE TRIGGER subscription_member_withdraw AFTER UPDATE OF status ON members FOR EACH ROW
 WHEN (OLD.status='active' AND NEW.status<>'active') EXECUTE FUNCTION withdraw_subscription_access_v1();

CREATE TABLE subscription_access_counters (
 access_id TEXT NOT NULL REFERENCES subscription_node_access(access_id),
 epoch TEXT NOT NULL,upload_bytes BIGINT NOT NULL CHECK(upload_bytes>=0),
 download_bytes BIGINT NOT NULL CHECK(download_bytes>=0),sample_order TEXT NOT NULL,sampled_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 day_up BIGINT NOT NULL,day_down BIGINT NOT NULL,
 month_up BIGINT NOT NULL,month_down BIGINT NOT NULL,
 PRIMARY KEY(access_id,epoch)
);

CREATE FUNCTION account_subscription_usage_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.payload->'accesses') j
 LEFT JOIN subscription_node_access a ON a.access_id=j->>'access_id' AND a.node_id=NEW.node_id
 LEFT JOIN subscription_access_counters c ON c.access_id=j->>'access_id' AND c.epoch=NEW.epoch
 WHERE (NEW.sample_order>=c.sample_order AND ((j->>'upload_bytes')::bigint<c.upload_bytes OR (j->>'download_bytes')::bigint<c.download_bytes))
 OR (NEW.sample_order<=c.sample_order AND ((j->>'upload_bytes')::bigint>c.upload_bytes OR (j->>'download_bytes')::bigint>c.download_bytes))
 OR a.access_id IS NULL OR a.member_id IS DISTINCT FROM j->>'member_id'
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.payload->'members') u WHERE u->>'member_id'=a.member_id))
 THEN RAISE EXCEPTION 'usage_batch_conflict' USING ERRCODE='23514'; END IF;
 INSERT INTO subscription_access_counters(access_id,epoch,upload_bytes,download_bytes,sample_order,sampled_at,received_at,day_up,day_down,month_up,month_down)
 SELECT j->>'access_id',NEW.epoch,(j->>'upload_bytes')::bigint,(j->>'download_bytes')::bigint,NEW.sample_order,NEW.sampled_at,NEW.received_at,
 (j->>'upload_bytes')::bigint,(j->>'download_bytes')::bigint,
 (j->>'upload_bytes')::bigint,(j->>'download_bytes')::bigint
 FROM jsonb_array_elements(NEW.payload->'accesses') j
 ON CONFLICT(access_id,epoch) DO UPDATE SET upload_bytes=excluded.upload_bytes,download_bytes=excluded.download_bytes,
 received_at=excluded.received_at,
 day_up=(excluded.upload_bytes-subscription_access_counters.upload_bytes)+CASE WHEN substr(excluded.received_at,1,10)=substr(subscription_access_counters.received_at,1,10) THEN subscription_access_counters.day_up ELSE 0 END,
 day_down=(excluded.download_bytes-subscription_access_counters.download_bytes)+CASE WHEN substr(excluded.received_at,1,10)=substr(subscription_access_counters.received_at,1,10) THEN subscription_access_counters.day_down ELSE 0 END,
 month_up=(excluded.upload_bytes-subscription_access_counters.upload_bytes)+CASE WHEN substr(excluded.received_at,1,7)=substr(subscription_access_counters.received_at,1,7) THEN subscription_access_counters.month_up ELSE 0 END,
 month_down=(excluded.download_bytes-subscription_access_counters.download_bytes)+CASE WHEN substr(excluded.received_at,1,7)=substr(subscription_access_counters.received_at,1,7) THEN subscription_access_counters.month_down ELSE 0 END,
 sample_order=excluded.sample_order,sampled_at=excluded.sampled_at
 WHERE excluded.sample_order>subscription_access_counters.sample_order;
 RETURN NEW;
END $fn$;
CREATE TRIGGER subscription_access_account AFTER INSERT ON node_usage_batches FOR EACH ROW WHEN (NEW.payload ? 'accesses') EXECUTE FUNCTION account_subscription_usage_v1();

CREATE FUNCTION sync_subscription_access_v1(s subscriptions, managed JSONB, append_only BOOLEAN DEFAULT FALSE) RETURNS VOID LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
DECLARE target RECORD;
BEGIN
 UPDATE subscription_node_access a SET enabled=0,retired=1 WHERE NOT append_only AND a.subscription_id=s.id AND a.retired=0 AND NOT EXISTS(
  SELECT 1 FROM jsonb_array_elements(managed) g CROSS JOIN LATERAL jsonb_array_elements(g->'nodes') n
   WHERE n->>'node_id'=a.node_id AND g->>'source_id'=a.source_id);
 FOR target IN SELECT n->>'node_id' AS node_id,min(g->>'source_id') AS source_id,min(coalesce((n->>'access_capacity')::int,1000)) AS capacity
    FROM jsonb_array_elements(managed) g CROSS JOIN LATERAL jsonb_array_elements(g->'nodes') n GROUP BY 1 ORDER BY 1 LOOP
  PERFORM 1 FROM node_instances WHERE id=target.node_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM subscription_node_access WHERE subscription_id=s.id AND node_id=target.node_id AND retired=0) THEN
   INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
    SELECT gen_random_uuid()::text,target.node_id,target.source_id,s.id,s.owner_id,idx,(s.status='active')::int
    FROM generate_series(0,target.capacity-1) idx WHERE NOT EXISTS(
     SELECT 1 FROM subscription_node_access WHERE node_id=target.node_id AND slot=idx AND retired=0)
    ORDER BY idx LIMIT 1;
   IF NOT FOUND THEN RAISE EXCEPTION 'subscription_node_full';END IF;
  ELSIF EXISTS(SELECT 1 FROM subscription_node_access WHERE subscription_id=s.id AND node_id=target.node_id AND retired=0 AND slot>=target.capacity) THEN
   RAISE EXCEPTION 'subscription_node_full';
  END IF;
 END LOOP;
END $fn$;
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
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id AND (rc.resource_kind='subscription_restore' OR rc.response_json='{"ok":true}' OR (s.revision=1 AND s.status='active'))) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind IN('subscription','subscription_restore');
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
 WHEN 'subscription_rotate' THEN
  IF jsonb_typeof(p_input->'links') IS DISTINCT FROM 'array' OR
    (SELECT count(*) FROM subscription_links WHERE subscription_id=v_id)<>jsonb_array_length(p_input->'links')
    THEN RAISE EXCEPTION 'revision_conflict'; END IF;
  UPDATE subscription_links l SET token_hash=j->>'hash',sealed_token=j->>'sealed',updated_at=v_time
    FROM jsonb_array_elements(p_input->'links') j WHERE l.subscription_id=v_id AND l.id=j->>'id';
  GET DIAGNOSTICS v_limit=ROW_COUNT;
  IF v_limit<>jsonb_array_length(p_input->'links') THEN RAISE EXCEPTION 'revision_conflict'; END IF;
  WITH retired AS (UPDATE subscription_node_access SET retired=1,enabled=0 WHERE subscription_id=v_id AND retired=0 RETURNING *)
  INSERT INTO subscription_node_access(access_id,node_id,source_id,subscription_id,member_id,slot,enabled)
   SELECT gen_random_uuid()::text,node_id,source_id,v_id,actor.id,slot,(old.status='active')::int FROM retired;
  IF r IS NOT NULL THEN
   IF r->>'resource_kind' IS DISTINCT FROM 'subscription' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  END IF;
  UPDATE subscriptions SET token_hash=p_input->>'hash',sealed_token=p_input->>'sealed',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='link_rotated';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 IF p_action IN('subscription_create','subscription_update') THEN
  PERFORM sync_subscription_access_v1(s,checks->'managed') FROM subscriptions s WHERE s.id=v_id;
 END IF;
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
 IF SQLERRM IN('revision_conflict','usage_content_limit','subscription_node_full') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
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
   ELSE RETURN jsonb_build_object('error','invalid_input');
  END CASE;
 END IF;
 UPDATE subscriptions SET revision=revision+1,updated_at=v_time WHERE id=v_id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||v_action,CASE WHEN v_link='default' THEN v_id ELSE v_link END,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

REVOKE ALL ON subscription_node_access,authorized_subscription_access,subscription_access_counters FROM PUBLIC;
REVOKE ALL ON FUNCTION mark_subscription_access_v1(),subscription_access_lifecycle_v1(),account_subscription_usage_v1(),sync_subscription_access_v1(subscriptions,jsonb,boolean) FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
 GRANT SELECT,INSERT,UPDATE ON subscription_node_access,subscription_access_counters TO service_role;
 GRANT SELECT ON authorized_subscription_access TO service_role;
 GRANT EXECUTE ON FUNCTION sync_subscription_access_v1(subscriptions,jsonb,boolean) TO service_role;
 END IF;
END $roles$;

CREATE OR REPLACE FUNCTION group_change_v1(p_action text, p_input jsonb, p_request_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path FROM CURRENT
 SET default_transaction_isolation TO 'serializable'
 SET statement_timeout TO '8s'
AS $function$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;v_id TEXT:=p_input->>'id';cfg JSONB:=p_input->'input';members_input JSONB;current_snapshot JSONB;result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'groups:manage','groups',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='group_snapshot' OR p_input->>'snapshot' IS NOT NULL THEN
  current_snapshot:=group_snapshot_v1(p,v_id);
  IF current_snapshot IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='group_snapshot' THEN RETURN jsonb_build_object('data',current_snapshot::TEXT);END IF;
  IF current_snapshot IS DISTINCT FROM (p_input->>'snapshot')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='group_delete' AND p_input->>'snapshot' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 members_input:=CASE WHEN p_action='group_members' THEN p_input->'member_ids' ELSE cfg->'member_ids' END;
 IF members_input IS NOT NULL AND ((SELECT count(*) FROM members WHERE status='active' AND id IN(SELECT jsonb_array_elements_text(members_input)))<>jsonb_array_length(members_input) OR (p_action='group_update' AND cfg->>'status'<>'active')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 CASE p_action
 WHEN 'group_update' THEN
  UPDATE member_groups SET name=cfg->>'name',status=cfg->>'status',revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER AND (members_input IS NULL OR status='active');
 WHEN 'group_members' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER AND status='active';
 WHEN 'group_delete' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND created_by=actor.id AND revision=(p_input->>'revision')::INTEGER;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='group_delete' THEN
  UPDATE sources s SET visibility=CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END,
    sharing=jsonb_set(jsonb_set(sharing,'{visibility}',to_jsonb(CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END)),'{groups}',(SELECT COALESCE(jsonb_agg(x),'[]'::JSONB) FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'<>v_id)),revision=revision+1
    WHERE s.owner_id=actor.id AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=v_id);
  DELETE FROM member_group_members WHERE group_id=v_id;
  DELETE FROM member_groups WHERE id=v_id;
 ELSIF members_input IS NOT NULL THEN
  DELETE FROM member_group_members WHERE group_id=v_id;
  INSERT INTO member_group_members(group_id,member_id) SELECT v_id,jsonb_array_elements_text(members_input);
 END IF;
 -- Evaluate the final membership union, not the intermediate empty set.
 IF p_action<>'group_delete' THEN
  UPDATE subscription_node_access a SET generation=generation+1 FROM sources s
   WHERE a.source_id=s.id AND a.retired=0 AND s.owner_id=actor.id AND s.kind='managed' AND s.visibility='groups'
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=v_id)
    AND NOT source_visible_v1(s,a.member_id,NULL);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE p_action WHEN 'group_delete' THEN 'group.deleted' WHEN 'group_members' THEN 'group.members_updated' ELSE 'group.updated' END,v_id,p_input->>'created_at',p_request_id);
 RETURN jsonb_build_object('data',result);
END $function$;

CREATE FUNCTION subscription_access_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; result JSONB; machine TEXT;
BEGIN
 IF p IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.node_id,t.subscription_id),'[]'::jsonb) INTO result FROM (
    SELECT a.node_id,a.subscription_id,a.member_id,max(1-a.retired) AS current,max((1-a.retired)*a.enabled) AS enabled,
     max(a.changed_revision) AS changed_revision,(m.heartbeat::jsonb->>'applied_revision')::bigint AS applied_revision,m.last_received_at,
     m.desired_revision,m.heartbeat::jsonb->>'core_state' AS core_state,
     bool_or(x.access_id IS NOT NULL)::int AS eligible,
     CASE WHEN m.owner_id=p->>'id' OR bool_or(x.access_id IS NOT NULL) THEN n.name END AS node_name,
     max(c.sampled_at) AS sampled_at,u.display_name AS display,CASE WHEN a.member_id=p->>'id' THEN s.name END AS name,
     coalesce(sum(c.day_up) FILTER (WHERE substr(c.received_at,1,10)=substr(to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD'),1,10)),0)::text AS day_up,
     coalesce(sum(c.day_down) FILTER (WHERE substr(c.received_at,1,10)=substr(to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD'),1,10)),0)::text AS day_down,
     coalesce(sum(c.month_up) FILTER (WHERE substr(c.received_at,1,7)=substr(to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD'),1,7)),0)::text AS month_up,
     coalesce(sum(c.month_down) FILTER (WHERE substr(c.received_at,1,7)=substr(to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD'),1,7)),0)::text AS month_down,
     coalesce(sum(c.upload_bytes),0)::text up,coalesce(sum(c.download_bytes),0)::text down
    FROM subscription_node_access a JOIN node_instances n ON n.id=a.node_id JOIN machine_runtime m ON m.id=n.machine_id
      JOIN members u ON u.id=a.member_id LEFT JOIN subscriptions s ON s.id=a.subscription_id
      LEFT JOIN authorized_subscription_access x ON x.access_id=a.access_id
    LEFT JOIN subscription_access_counters c ON c.access_id=a.access_id
    WHERE ((a.subscription_id=p_input->>'subscription' AND a.member_id=p->>'id' AND s.owner_id=a.member_id) OR
           (n.machine_id=p_input->>'machine' AND m.owner_id=p->>'id'))
    GROUP BY a.node_id,a.subscription_id,a.member_id,m.heartbeat,m.last_received_at,u.display_name,s.name,m.desired_revision,m.owner_id,n.name
  ) t;
 ELSE
  IF p_input->>'machine_hash' IS NOT NULL THEN
   SELECT machine_id INTO machine FROM machine_identity_v1(p_input->>'machine_hash');
   IF machine IS NULL THEN RETURN jsonb_build_object('error','authentication_required'); END IF;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('node_id',a.node_id,'member_id',a.member_id,'access_id',a.access_id,'generation',a.generation,'slot',a.slot,'desired_revision',m.desired_revision) ORDER BY a.node_id,a.slot),'[]'::jsonb)
   INTO result FROM authorized_subscription_access a JOIN machines m ON m.id=a.machine_id
   WHERE CASE WHEN machine IS NOT NULL THEN a.machine_id=machine ELSE a.subscription_id=p_input->>'subscription' AND EXISTS(
     SELECT 1 FROM subscriptions s WHERE s.id=a.subscription_id AND s.revision=(p_input->>'revision')::bigint AND
     ((s.token_hash=p_input->>'token_hash' AND s.default_link_status='active') OR EXISTS(
       SELECT 1 FROM subscription_links l WHERE l.subscription_id=s.id AND l.token_hash=p_input->>'token_hash' AND l.status='active'))) END;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION subscription_access_read_v1(jsonb) FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION subscription_access_read_v1(jsonb) TO service_role; END IF;
END $roles$;

-- A node with no accounts can be idle before the first subscription is saved.
-- Deliveries still require a live listener and the exact applied revision.
CREATE OR REPLACE FUNCTION managed_source_current_v1(p JSONB,g JSONB,p_now BIGINT,p_member_preview BOOLEAN) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=COALESCE(p_now,floor(extract(epoch FROM clock_timestamp())*1000));v_low TEXT;v_high TEXT;
BEGIN
 IF p_member_preview AND p->>'kind'='key' THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSE SELECT * INTO actor FROM managed_source_actor_v1(p);END IF;
 IF actor.id IS NULL THEN RETURN FALSE;END IF;
 IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=g->>'source_id' AND s.revision=(g->>'source_revision')::BIGINT AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' AND NOT p_member_preview THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id)) FOR SHARE) THEN RETURN FALSE;END IF;
 IF jsonb_typeof(g->'nodes') IS DISTINCT FROM 'array' OR jsonb_array_length(g->'nodes') NOT BETWEEN 1 AND 100 THEN RETURN FALSE;END IF;
 v_low:=to_char(to_timestamp((v_now-90000)::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_high:=to_char(to_timestamp(v_now::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'nodes') j WHERE NOT EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.revision=(j->>'node_revision')::BIGINT AND v.sealed=1
 WHERE b.source_id=g->>'source_id' AND n.id=j->>'node_id' AND n.machine_id=j->>'machine_id' AND m.owner_id=s.owner_id AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired'
 AND m.revision=(j->>'machine_revision')::BIGINT AND m.desired_revision=(j->>'desired_revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id)
 AND m.last_received_at>=v_low AND m.last_received_at<=v_high AND (m.heartbeat::JSONB->>'core_state'='running'
  OR (p_member_preview AND p->>'kind'<>'subscription_generation' AND m.heartbeat::JSONB->>'core_state'='stopped'
  AND NOT EXISTS(SELECT 1 FROM authorized_subscription_access a WHERE a.node_id=n.id))) AND (m.heartbeat::JSONB->>'applied_revision')::BIGINT=m.desired_revision));
END $fn$;
-- A download may append grants only for its own live subscription. The
-- distribution guard still requires a running listener with the new revision.
CREATE FUNCTION managed_source_follow_v1(x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE p JSONB:=x->'principal'; g JSONB:=x->'expected'; sub subscriptions%ROWTYPE;
BEGIN
 SELECT * INTO sub FROM subscriptions WHERE id=p->>'subscription_id' AND owner_id=p->>'id'
  AND revision=(p->>'subscription_revision')::bigint AND status='active' FOR UPDATE;
 IF NOT FOUND OR p->>'kind' IS DISTINCT FROM 'subscription' OR NOT managed_source_current_v1(p,g,NULL,TRUE) THEN
  RETURN jsonb_build_object('error','managed_source_changed');
 END IF;
 PERFORM sync_subscription_access_v1(sub,jsonb_build_array(g),TRUE);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM='subscription_node_full' THEN RETURN jsonb_build_object('error','managed_source_changed'); END IF;
 RAISE;
END $fn$;
REVOKE ALL ON FUNCTION managed_source_follow_v1(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION sync_subscription_access_v1(subscriptions,jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON subscription_node_access,subscription_access_counters,authorized_subscription_access FROM PUBLIC;
DO $grants$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT EXECUTE ON FUNCTION managed_source_follow_v1(jsonb) TO service_role;
  GRANT SELECT,INSERT,UPDATE ON subscription_node_access,subscription_access_counters TO service_role;
  GRANT SELECT ON authorized_subscription_access TO service_role;
  GRANT EXECUTE ON FUNCTION sync_subscription_access_v1(subscriptions,jsonb,boolean) TO service_role;
 END IF;
END $grants$;
CREATE OR REPLACE FUNCTION agent_usage_receive_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE b JSONB:=p_input->'batch'; v_machine TEXT; v_revision BIGINT; v_hash TEXT; v_delta JSONB; v_inserted INTEGER;
BEGIN
 SELECT machine_id INTO v_machine FROM machine_identity_v1(p_input->>'token_hash');
 IF v_machine IS NULL THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 -- Serialize batches with configuration/revocation changes and other usage writes.
 PERFORM 1 FROM machines WHERE id=v_machine FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM machine_identity_v1(p_input->>'token_hash') WHERE machine_id=v_machine) THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 IF NOT EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=b->>'node_id' AND machine_id=v_machine AND revision=(b->>'revision')::BIGINT AND sealed=1 AND (b->>'sampled_at')::TIMESTAMPTZ>=created_at::TIMESTAMPTZ-INTERVAL '5 minutes')
 OR (SELECT count(*) FROM node_version_members WHERE node_id=b->>'node_id' AND revision=(b->>'revision')::BIGINT)<>jsonb_array_length(b->'members')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(b->'members')j WHERE NOT EXISTS(SELECT 1 FROM node_version_members WHERE node_id=b->>'node_id' AND revision=(b->>'revision')::BIGINT AND member_id=j->>'member_id')) THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT revision INTO v_revision FROM node_usage_epochs WHERE machine_id=v_machine AND node_id=b->>'node_id' AND epoch=b->>'epoch';
 IF FOUND AND v_revision<>(b->>'revision')::BIGINT THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT payload_hash INTO v_hash FROM (SELECT payload_hash FROM node_usage_batches WHERE machine_id=v_machine AND batch_id=b->>'batch_id' UNION ALL SELECT payload_hash FROM node_usage_receipts WHERE machine_id=v_machine AND batch_id=b->>'batch_id')r WHERE payload_hash<>p_input->>'payload_hash' LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(b->'members')j JOIN node_usage_current_counters c ON c.machine_id=v_machine AND c.node_id=b->>'node_id' AND c.epoch=b->>'epoch' AND c.member_id=j->>'member_id'
 WHERE (p_input->>'sample_order'>=c.sampled_at AND ((j->>'upload_bytes')::NUMERIC<c.upload_bytes::NUMERIC OR (j->>'download_bytes')::NUMERIC<c.download_bytes::NUMERIC))
 OR (p_input->>'sample_order'<=c.sampled_at AND ((j->>'upload_bytes')::NUMERIC>c.upload_bytes::NUMERIC OR (j->>'download_bytes')::NUMERIC>c.download_bytes::NUMERIC))) THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('member_id',j->>'member_id','upload_bytes',GREATEST(0,(j->>'upload_bytes')::NUMERIC-COALESCE(c.upload_bytes::NUMERIC,0))::TEXT,'download_bytes',GREATEST(0,(j->>'download_bytes')::NUMERIC-COALESCE(c.download_bytes::NUMERIC,0))::TEXT) ORDER BY j->>'member_id'),'[]'::JSONB) INTO v_delta
 FROM jsonb_array_elements(b->'members')j LEFT JOIN node_usage_current_counters c ON c.machine_id=v_machine AND c.node_id=b->>'node_id' AND c.epoch=b->>'epoch' AND c.member_id=j->>'member_id';
 INSERT INTO node_usage_epochs VALUES(v_machine,b->>'node_id',b->>'epoch',(b->>'revision')::BIGINT,p_input->>'received_at') ON CONFLICT DO NOTHING;
 INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,sample_order,delta_payload)
 SELECT v_machine,b->>'batch_id',b->>'node_id',b->>'epoch',p_input->>'payload_hash',b,b->>'sampled_at',p_input->>'received_at',p_input->>'sample_order',v_delta
 WHERE NOT EXISTS(SELECT 1 FROM node_usage_receipts WHERE machine_id=v_machine AND batch_id=b->>'batch_id') ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 RETURN jsonb_build_object('data',jsonb_build_object('batch_id',b->>'batch_id','replayed',v_inserted=0));
EXCEPTION WHEN check_violation THEN
 IF SQLERRM='usage_batch_conflict' THEN RETURN jsonb_build_object('error','usage_batch_conflict'); END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION agent_audience_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_machine machines%ROWTYPE;c JSONB;v_expected JSONB;v_revision BIGINT;v_now TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 IF p_action='managed_audience' THEN RETURN jsonb_build_object('data',managed_node_audience_v1(p_input->>'node_id'));END IF;
 IF p_action NOT IN('agent_audience_assert','agent_audience_apply') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT m.* INTO v_machine FROM machines m JOIN machine_credentials credential ON credential.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE credential.token_hash=p_input->>'hash' AND credential.revoked_at IS NULL AND owner.status='active' AND m.enrollment_state='paired' AND m.id=p_input->>'machine_id' AND m.revision=(p_input->>'revision')::BIGINT FOR UPDATE OF m FOR SHARE OF credential,owner;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='agent_audience_assert' THEN
  IF (p_input->>'desired_revision')::bigint<>v_machine.desired_revision THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(p_input->'audiences') LOOP
   SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(c->'members');
   IF managed_node_audience_v1(c->>'node_id')<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  INSERT INTO node_connection_metadata(node_id,tls_required) SELECT n.id,CASE WHEN (x->>'tls_required')::BOOLEAN THEN 1 ELSE 0 END FROM jsonb_array_elements(p_input->'metadata') x JOIN node_instances n ON n.id=x->>'node_id' WHERE n.machine_id=v_machine.id AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(x->>'revision')::BIGINT ON CONFLICT(node_id) DO NOTHING;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF jsonb_typeof(p_input->'changes') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'changes') NOT BETWEEN 1 AND 100 OR v_machine.desired_revision>=9007199254740991 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF (SELECT count(DISTINCT x->>'node_id') FROM jsonb_array_elements(p_input->'changes') x)<>jsonb_array_length(p_input->'changes') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 -- Validate the entire batch before its first write.
 FOR c IN SELECT value FROM jsonb_array_elements(p_input->'changes') LOOP
  v_revision:=(c->>'revision')::BIGINT;
  IF NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.id=c->>'node_id' AND n.machine_id=v_machine.id AND n.sharing_managed=1 AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=v_revision) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(COALESCE(c->'desired_members',c->'members'));
  IF managed_node_audience_v1(c->>'node_id')<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(c->'members') x WHERE NOT v_expected ? x) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 END LOOP;
 FOR c IN SELECT value FROM jsonb_array_elements(p_input->'changes') LOOP
  v_revision:=(c->>'revision')::BIGINT+1;
  INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(c->>'node_id',v_machine.id,v_revision,c->>'ciphertext',v_now);
  INSERT INTO node_version_members(node_id,revision,member_id) SELECT c->>'node_id',v_revision,value FROM jsonb_array_elements_text(c->'members');
  UPDATE node_config_versions SET sealed=1 WHERE node_id=c->>'node_id' AND revision=v_revision;
  UPDATE node_dns_expectations SET node_revision=v_revision,revision=revision+1 WHERE node_id=c->>'node_id' AND node_revision=v_revision-1 AND EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=c->>'node_id' AND operation_kind='create' AND state IN('waiting_address','pending'));
  UPDATE node_certificate_selections SET member_revision=v_revision WHERE node_id=c->>'node_id' AND COALESCE(member_revision,(SELECT node_revision FROM certificate_deployments WHERE request_id=node_certificate_selections.request_id))=v_revision-1;
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=c->>'node_id');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,resource_revision) VALUES(c->>'audit_id',v_machine.owner_id,'agent.node_members_reconciled',c->>'node_id',v_now,v_revision);
 END LOOP;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=v_machine.id;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
-- Force even zero-subscription machines to drop the old shared accounts.
UPDATE machines SET desired_revision=desired_revision+1 WHERE EXISTS (
 SELECT 1 FROM node_instances n WHERE n.machine_id=machines.id AND n.sharing_managed=1 AND n.archived_at IS NULL
);
