ALTER TABLE subscriptions ADD COLUMN quota_policy TEXT, ADD COLUMN quota_meter TEXT CHECK(
 (quota_meter::jsonb->>'charged_up')::numeric+(quota_meter::jsonb->>'charged_down')::numeric<=9223372036854775807);
CREATE INDEX subscription_due ON subscriptions (((quota_policy::jsonb->>'due')::bigint))
 WHERE quota_policy::jsonb->>'due' IS NOT NULL;
ALTER TABLE subscriptions ADD COLUMN quota_blocked INTEGER GENERATED ALWAYS AS (
 (coalesce((quota_policy::jsonb->>'expired')::boolean,false) OR coalesce(
 (quota_meter::jsonb->>'charged_up')::numeric+(quota_meter::jsonb->>'charged_down')::numeric >= (quota_policy::jsonb->>'limit')::numeric,false))::int
) STORED;

CREATE TABLE machine_charge_history (
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 revision bigint NOT NULL,factor integer NOT NULL CHECK(factor IN (1,2)),PRIMARY KEY(machine_id,revision)
);
CREATE FUNCTION machine_charge_change_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 NEW.desired_revision:=NEW.desired_revision+1;
 INSERT INTO machine_charge_history VALUES(NEW.id,NEW.desired_revision,CASE WHEN NEW.record::jsonb->>'billing_direction'='both' THEN 2 ELSE 1 END);
 RETURN NEW;
END $fn$;
CREATE TRIGGER machine_charge_change BEFORE UPDATE OF record ON machines FOR EACH ROW
 WHEN (coalesce(NEW.record::jsonb->>'billing_direction','unknown')<>coalesce(OLD.record::jsonb->>'billing_direction','unknown'))
 EXECUTE FUNCTION machine_charge_change_v1();

-- Only a preconfigured 2x rate needs a new Agent epoch. Existing counters stay at 1x.
UPDATE machines SET desired_revision=desired_revision+1
 WHERE deleted_at IS NULL AND record::jsonb->>'billing_direction'='both';
INSERT INTO machine_charge_history(machine_id,revision,factor)
 SELECT id,desired_revision,2 FROM machines WHERE deleted_at IS NULL AND record::jsonb->>'billing_direction'='both';
ALTER TABLE subscription_access_counters ADD COLUMN factor integer NOT NULL DEFAULT 1 CHECK(factor IN (1,2)),
 ADD COLUMN first_at bigint NOT NULL DEFAULT 0, ADD COLUMN control_revision bigint NOT NULL DEFAULT 0;
UPDATE subscription_access_counters SET first_at=floor(extract(epoch from sampled_at::timestamptz));

CREATE FUNCTION subscription_meter_v1(sid text, policy jsonb) RETURNS text LANGUAGE sql SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object(
 'up',coalesce(sum(c.upload_bytes),0)::text,'down',coalesce(sum(c.download_bytes),0)::text,
 'charged_up',coalesce(sum(c.upload_bytes::numeric*c.factor),0)::text,'charged_down',coalesce(sum(c.download_bytes::numeric*c.factor),0)::text,
 'since',to_char(to_timestamp(min(c.first_at)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'sampled_at',max(c.sampled_at),'partial',EXISTS(
   SELECT 1 FROM subscription_node_access a0 JOIN subscription_access_counters c0 ON c0.access_id=a0.access_id
   WHERE a0.subscription_id=sid AND c0.first_at<(policy->>'start')::bigint
   AND extract(epoch from (substr(c0.sampled_at,1,19)||'Z')::timestamptz)>=(policy->>'start')::bigint))::text
 FROM subscription_node_access a JOIN subscription_access_counters c ON c.access_id=a.access_id
 WHERE a.subscription_id=sid AND c.first_at>=coalesce((policy->>'start')::bigint,0) AND c.first_at<coalesce((policy->>'end')::bigint,253402300800)
$fn$;
UPDATE subscriptions SET quota_meter=subscription_meter_v1(id,null) WHERE EXISTS(
 SELECT 1 FROM subscription_node_access a JOIN subscription_access_counters c ON c.access_id=a.access_id WHERE a.subscription_id=subscriptions.id);

CREATE FUNCTION subscription_window_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF OLD.quota_policy::jsonb->>'start' IS DISTINCT FROM NEW.quota_policy::jsonb->>'start' THEN
   NEW.quota_meter:=subscription_meter_v1(NEW.id,NEW.quota_policy::jsonb);
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER subscription_window BEFORE UPDATE OF quota_policy ON subscriptions FOR EACH ROW EXECUTE FUNCTION subscription_window_v1();
CREATE FUNCTION quota_roster_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 UPDATE machines SET desired_revision=desired_revision+1 WHERE id IN (
 SELECT n.machine_id FROM subscription_node_access a JOIN node_instances n ON n.id=a.node_id
 WHERE a.subscription_id=NEW.id AND a.retired=0);
 RETURN NEW;
END $fn$;
CREATE TRIGGER quota_roster AFTER UPDATE OF quota_policy,quota_meter ON subscriptions FOR EACH ROW
 WHEN (NEW.quota_blocked<>OLD.quota_blocked OR NEW.quota_policy::jsonb->>'end' IS DISTINCT FROM OLD.quota_policy::jsonb->>'end')
 EXECUTE FUNCTION quota_roster_v1();

CREATE FUNCTION subscription_charge_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
DECLARE u numeric:=NEW.upload_bytes-coalesce(OLD.upload_bytes,0);d numeric:=NEW.download_bytes-coalesce(OLD.download_bytes,0);
BEGIN
 UPDATE subscriptions SET quota_meter=jsonb_build_object(
  'up',(coalesce((quota_meter::jsonb->>'up')::numeric,0)+u)::text,
  'down',(coalesce((quota_meter::jsonb->>'down')::numeric,0)+d)::text,
  'charged_up',(coalesce((quota_meter::jsonb->>'charged_up')::numeric,0)+u*NEW.factor)::text,
  'charged_down',(coalesce((quota_meter::jsonb->>'charged_down')::numeric,0)+d*NEW.factor)::text,
  'since',least(quota_meter::jsonb->>'since',NEW.sampled_at),
  'sampled_at',greatest(quota_meter::jsonb->>'sampled_at',NEW.sampled_at),
  'partial',coalesce((quota_meter::jsonb->>'partial')::boolean,false))::text
 WHERE id=(SELECT subscription_id FROM subscription_node_access WHERE access_id=NEW.access_id)
 AND NEW.first_at>=coalesce((quota_policy::jsonb->>'start')::bigint,0) AND NEW.first_at<coalesce((quota_policy::jsonb->>'end')::bigint,253402300800);
 IF NOT FOUND AND TG_OP='UPDATE' THEN
  UPDATE subscriptions SET quota_meter=jsonb_set(quota_meter::jsonb,'{partial}','true')::text
  WHERE id=(SELECT subscription_id FROM subscription_node_access WHERE access_id=NEW.access_id)
  AND NEW.first_at<(quota_policy::jsonb->>'start')::bigint
  AND extract(epoch from (substr(NEW.sampled_at,1,19)||'Z')::timestamptz)>=(quota_policy::jsonb->>'start')::bigint
  AND quota_meter::jsonb->>'partial'='false';
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER subscription_charge AFTER INSERT OR UPDATE ON subscription_access_counters FOR EACH ROW EXECUTE FUNCTION subscription_charge_v1();
CREATE OR REPLACE VIEW authorized_subscription_access AS
 SELECT a.*,n.machine_id FROM subscription_node_access a JOIN subscriptions sub ON sub.id=a.subscription_id AND sub.owner_id=a.member_id
 JOIN node_instances n ON n.id=a.node_id
 JOIN source_managed_nodes b ON b.node_id=n.id AND b.source_id=a.source_id
 JOIN sources s ON s.id=b.source_id JOIN members u ON u.id=a.member_id AND u.status='active'
 JOIN machines m ON m.id=n.machine_id AND m.owner_id=s.owner_id
 WHERE sub.quota_blocked=0 AND coalesce((sub.quota_policy::jsonb->>'expires_at')::bigint,253402300800)>extract(epoch from now()) AND a.retired=0 AND a.enabled=1 AND sub.status='active' AND sub.sealed_token<>'' AND n.archived_at IS NULL AND n.paused=0
 AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND source_visible_v1(s,u.id,NULL);


CREATE OR REPLACE FUNCTION account_subscription_usage_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
DECLARE ctrl bigint:=coalesce((NEW.payload->>'control_revision')::bigint,0); mult integer;
BEGIN
 SELECT factor INTO mult FROM machine_charge_history WHERE machine_id=NEW.machine_id AND revision=ctrl;
 PERFORM s.id FROM subscriptions s JOIN subscription_node_access a ON a.subscription_id=s.id
 JOIN jsonb_array_elements(NEW.payload->'accesses') j ON a.access_id=j->>'access_id' ORDER BY s.id FOR UPDATE OF s;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.payload->'accesses') j
 LEFT JOIN subscription_node_access a ON a.access_id=j->>'access_id' AND a.node_id=NEW.node_id
 LEFT JOIN subscription_access_counters c ON c.access_id=j->>'access_id' AND c.epoch=NEW.epoch
 WHERE (NEW.sample_order>=c.sample_order AND ((j->>'upload_bytes')::bigint<c.upload_bytes OR (j->>'download_bytes')::bigint<c.download_bytes))
 OR (NEW.sample_order<=c.sample_order AND ((j->>'upload_bytes')::bigint>c.upload_bytes OR (j->>'download_bytes')::bigint>c.download_bytes))
 OR (ctrl<>0 AND mult IS NULL) OR c.control_revision<>ctrl OR a.access_id IS NULL OR a.member_id IS DISTINCT FROM j->>'member_id'
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.payload->'members') u WHERE u->>'member_id'=a.member_id))
 THEN RAISE EXCEPTION 'usage_batch_conflict' USING ERRCODE='23514'; END IF;
 INSERT INTO subscription_access_counters(factor,first_at,control_revision,access_id,epoch,upload_bytes,download_bytes,sample_order,sampled_at,received_at,day_up,day_down,month_up,month_down)
 SELECT coalesce(mult,1),extract(epoch from (substr(NEW.sampled_at,1,19)||'Z')::timestamptz),ctrl,j->>'access_id',NEW.epoch,(j->>'upload_bytes')::bigint,(j->>'download_bytes')::bigint,NEW.sample_order,NEW.sampled_at,NEW.received_at,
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

CREATE OR REPLACE FUNCTION subscription_access_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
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
     coalesce(sum(c.upload_bytes::numeric*c.factor),0)::text charged_up,coalesce(sum(c.download_bytes::numeric*c.factor),0)::text charged_down,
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
  SELECT coalesce(jsonb_agg(jsonb_build_object('node_id',a.node_id,'member_id',a.member_id,'access_id',a.access_id,'generation',a.generation,'slot',a.slot,'desired_revision',m.desired_revision,'meter_revision',(SELECT MAX(revision) FROM machine_charge_history WHERE machine_id=m.id),'boundary',(s0.quota_policy::jsonb->>'end')::bigint) ORDER BY a.node_id,a.slot),'[]'::jsonb)
   INTO result FROM authorized_subscription_access a JOIN subscriptions s0 ON s0.id=a.subscription_id JOIN machines m ON m.id=a.machine_id
   WHERE CASE WHEN machine IS NOT NULL THEN a.machine_id=machine ELSE a.subscription_id=p_input->>'subscription' AND EXISTS(
     SELECT 1 FROM subscriptions s WHERE s.id=a.subscription_id AND s.revision=(p_input->>'revision')::bigint AND
     ((s.token_hash=p_input->>'token_hash' AND s.default_link_status='active') OR EXISTS(
       SELECT 1 FROM subscription_links l WHERE l.subscription_id=s.id AND l.token_hash=p_input->>'token_hash' AND l.status='active'))) END;
 END IF;
 RETURN jsonb_build_object('data',result);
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
 WHEN 'subscription_adjust' THEN
  IF r->>'resource_kind' IS DISTINCT FROM 'subscription' OR r->>'resource_id' IS DISTINCT FROM v_id OR old.quota_policy IS DISTINCT FROM p_input->>'expected'
    OR (old.quota_policy::jsonb->>'end')::bigint<=v_now THEN RAISE EXCEPTION 'revision_conflict'; END IF;
  UPDATE subscriptions SET quota_policy=p_input->>'policy',revision=revision+1,updated_at=v_time WHERE id=v_id;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription',v_id,r->>'response_json',NULL,(r->>'created_at')::bigint,(r->>'expires_at')::bigint);
  v_action:='quota_adjusted';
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
  IF checks->>'policy' IS NOT NULL THEN
    IF p_action='subscription_update' AND (old.quota_policy IS DISTINCT FROM checks->>'expectedPolicy' OR old.quota_meter IS DISTINCT FROM checks->>'expectedMeter' OR (old.quota_policy::jsonb->>'due')::bigint<=v_now) THEN RAISE EXCEPTION 'revision_conflict'; END IF;
    UPDATE subscriptions SET quota_policy=checks->>'policy' WHERE id=v_id;
  END IF;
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


-- The Worker computes IANA boundaries. Only due policies with the exact
-- previously read revision and policy can advance. No read-modify-write of bytes.
CREATE FUNCTION subscription_period_v1(p_input jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
DECLARE result jsonb; v_now bigint:=floor(extract(epoch from clock_timestamp()));
BEGIN
 IF p_input ? 'changes' THEN
  UPDATE subscriptions s SET quota_policy=j->>'next' FROM jsonb_array_elements(p_input->'changes') j
  WHERE s.id=j->>'id' AND s.quota_policy=j->>'previous' AND (s.quota_policy::jsonb->>'due')::bigint<=v_now;
  RETURN '[]'::jsonb;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) INTO result FROM (
  SELECT id,quota_policy FROM subscriptions
  WHERE quota_policy::jsonb->>'due' IS NOT NULL AND (quota_policy::jsonb->>'due')::bigint<=v_now
  AND (p_input->>'id' IS NULL OR id=p_input->>'id')
  ORDER BY (quota_policy::jsonb->>'due')::bigint LIMIT 64
 ) t;
 RETURN result;
END $fn$;
REVOKE ALL ON machine_charge_history FROM PUBLIC;
REVOKE ALL ON FUNCTION subscription_period_v1(jsonb),subscription_meter_v1(text,jsonb),machine_charge_change_v1(),quota_roster_v1(),subscription_charge_v1(),subscription_window_v1() FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT ON machine_charge_history TO service_role;
  GRANT EXECUTE ON FUNCTION subscription_period_v1(jsonb),subscription_meter_v1(text,jsonb) TO service_role;
 END IF;
END $roles$;
