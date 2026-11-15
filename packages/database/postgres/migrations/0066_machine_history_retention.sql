CREATE TABLE usage_history_boundaries(machine_id TEXT NOT NULL,node_id TEXT NOT NULL,removed_through TEXT NOT NULL,PRIMARY KEY(machine_id,node_id),FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id));
CREATE INDEX node_usage_samples ON node_usage_batches(machine_id,node_id,sample_order,batch_id);
CREATE FUNCTION machine_history_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; result JSONB; v_count INTEGER; v_bytes BIGINT;
BEGIN
 IF p_action='machine_history_prune' THEN
  IF (p_input->>'batch_size')::INTEGER NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'invalid cleanup batch size';END IF;
  WITH page AS MATERIALIZED (SELECT j.machine_id,j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.received_at<p_input->>'cutoff' AND (EXISTS(SELECT 1 FROM machines m WHERE m.id=j.machine_id AND m.enrollment_state='revoked') OR EXISTS(SELECT 1 FROM machine_heartbeat_journal newer WHERE newer.machine_id=j.machine_id AND (newer.received_at,newer.generation,newer.sequence)>(j.received_at,j.generation,j.sequence))) ORDER BY j.received_at LIMIT (p_input->>'batch_size')::INTEGER)
  DELETE FROM machine_heartbeat_journal j USING page WHERE (j.machine_id,j.received_at,j.generation,j.sequence)=(page.machine_id,page.received_at,page.generation,page.sequence);
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN jsonb_build_object('data',jsonb_build_object('deleted',v_count));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF NOT EXISTS(SELECT 1 FROM machines m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id))) THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='machine_traffic_read' THEN
  IF NOT EXISTS(SELECT 1 FROM node_instances WHERE id=p_input->>'node' AND machine_id=p_input->>'machine') THEN RETURN jsonb_build_object('error','not_found');END IF;
  WITH page AS MATERIALIZED(SELECT payload,sample_order,batch_id FROM node_usage_batches WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node' AND sample_order>=p_input->>'start' AND sample_order<p_input->>'end' ORDER BY sample_order,batch_id LIMIT 2001)
  SELECT count(*),COALESCE(sum(length(payload::TEXT)),0),COALESCE(jsonb_agg(payload ORDER BY sample_order,batch_id),'[]'::JSONB) INTO v_count,v_bytes,result FROM page;
  IF v_count>2000 OR v_bytes>8388608 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('boundary',(SELECT removed_through FROM usage_history_boundaries WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node'),'batches',result);
 ELSIF p_action='machine_resource_history' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.received_at,r.boot_id,r.sequence),'[]'::JSONB) INTO result FROM (
   SELECT boot_id,sequence,payload->>'sampled_at' AS sampled_at,received_at,payload->'resources' AS resources FROM machine_heartbeat_journal WHERE machine_id=p_input->>'machine' AND received_at>=p_input->>'lower' AND received_at<p_input->>'to' ORDER BY received_at,boot_id,sequence LIMIT 20001)r;
  IF jsonb_array_length(result)>20000 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('machine_id',p_input->>'machine','from',p_input->>'from','to',p_input->>'to','retained_from',p_input->>'retained','points',result);
 ELSE RAISE EXCEPTION 'unknown history action';END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE TABLE storage_retention_policy(id INTEGER PRIMARY KEY CHECK(id=1),revision BIGINT NOT NULL DEFAULT 1,enabled BOOLEAN NOT NULL DEFAULT TRUE,budget_bytes BIGINT NOT NULL DEFAULT 500000000 CHECK(budget_bytes BETWEEN 1000000 AND 10000000000),high_percent INTEGER NOT NULL DEFAULT 80 CHECK(high_percent BETWEEN 20 AND 95),low_percent INTEGER NOT NULL DEFAULT 60 CHECK(low_percent>=10 AND low_percent<=high_percent-5),minimum_days INTEGER NOT NULL DEFAULT 8 CHECK(minimum_days BETWEEN 8 AND 365));
INSERT INTO storage_retention_policy(id) VALUES(1);
CREATE TABLE storage_retention_state(id INTEGER PRIMARY KEY CHECK(id=1),active BOOLEAN NOT NULL DEFAULT FALSE,last_run_slot BIGINT NOT NULL DEFAULT -1,status TEXT NOT NULL DEFAULT 'idle',last_compacted_rows INTEGER NOT NULL DEFAULT 0,last_run_at TEXT,scan_received_at TEXT,scan_machine_id TEXT,scan_batch_id TEXT);
INSERT INTO storage_retention_state(id) VALUES(1);
CREATE FUNCTION usage_delete_guard_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $$
BEGIN
 IF TG_TABLE_NAME='node_usage_receipts' THEN
  IF EXISTS(SELECT 1 FROM machines WHERE id=OLD.machine_id) THEN RAISE EXCEPTION 'compact usage receipt is retained' USING ERRCODE='23514';END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM storage_retention_policy p JOIN storage_retention_state s ON s.id=p.id WHERE p.id=1 AND p.enabled AND s.active AND s.status='reclaiming'
   AND OLD.received_at<to_char(LEAST(s.last_run_at::TIMESTAMPTZ-p.minimum_days*INTERVAL '1 day',date_trunc('month',s.last_run_at::TIMESTAMPTZ AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   AND OLD.sample_order<to_char(LEAST(s.last_run_at::TIMESTAMPTZ-p.minimum_days*INTERVAL '1 day',date_trunc('month',s.last_run_at::TIMESTAMPTZ AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS')||'000000Z'
   AND EXISTS(SELECT 1 FROM node_usage_receipts r WHERE r.machine_id=OLD.machine_id AND r.batch_id=OLD.batch_id AND r.payload_hash=OLD.payload_hash)
   AND OLD.batch_id<>(SELECT batch_id FROM node_usage_batches WHERE machine_id=OLD.machine_id AND node_id=OLD.node_id AND epoch=OLD.epoch ORDER BY sample_order DESC,batch_id DESC LIMIT 1))
  THEN RAISE EXCEPTION 'protected usage receipt' USING ERRCODE='23514';END IF;
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER usage_receipt_tombstone_keep BEFORE DELETE ON node_usage_receipts FOR EACH ROW EXECUTE FUNCTION usage_delete_guard_v1();
CREATE TRIGGER usage_detail_retention_guard BEFORE DELETE ON node_usage_batches FOR EACH ROW EXECUTE FUNCTION usage_delete_guard_v1();

CREATE FUNCTION storage_retention_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE;p storage_retention_policy%ROWTYPE;s storage_retention_state%ROWTYPE;v_now TIMESTAMPTZ:=to_timestamp(COALESCE((p_input->>'now')::NUMERIC,extract(epoch FROM clock_timestamp())*1000)/1000);v_at TEXT;v_cutoff TEXT;v_sample_cutoff TEXT;v_bytes BIGINT;v_budget BIGINT;v_slot BIGINT;v_scan INTEGER;v_batch INTEGER;v_page JSONB;v_candidates JSONB;v_scanned JSONB;v_compacted INTEGER:=0;v_status TEXT;v_policy JSONB:=p_input->'policy';
BEGIN
 IF p_action<>'storage_retention_run' THEN
  SELECT * INTO actor FROM business_actor_v1(p_input->'principal',floor(extract(epoch FROM clock_timestamp()))::BIGINT,'site:manage');
  IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 END IF;
 SELECT * INTO p FROM storage_retention_policy WHERE id=1 FOR UPDATE;
 SELECT * INTO s FROM storage_retention_state WHERE id=1 FOR UPDATE;
 IF p_action='storage_retention_update' THEN
  IF p.revision<>(p_input->>'revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE storage_retention_policy SET revision=revision+1,enabled=(v_policy->>'enabled')::BOOLEAN,budget_bytes=(v_policy->>'budget_bytes')::BIGINT,high_percent=(v_policy->>'high_percent')::INTEGER,low_percent=(v_policy->>'low_percent')::INTEGER,minimum_days=(v_policy->>'minimum_days')::INTEGER WHERE id=1;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'site.storage_retention_updated','instance',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
 END IF;
 v_at:=to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_cutoff:=to_char(LEAST(v_now-p.minimum_days*INTERVAL '1 day',date_trunc('month',v_now AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_sample_cutoff:=left(v_cutoff,23)||'000000Z';
 v_bytes:=pg_database_size(current_database());v_budget:=LEAST(p.budget_bytes,(p_input->>'maximum_budget')::BIGINT);
 v_status:=CASE WHEN NOT p.enabled THEN 'disabled' WHEN v_bytes<=v_budget*p.low_percent/100 THEN 'idle' WHEN NOT s.active THEN CASE WHEN v_bytes>=v_budget*p.high_percent/100 THEN 'pending' ELSE 'idle' END ELSE s.status END;
 IF p_action='storage_retention_read' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('policy',to_jsonb(p)-'id','sampled_at',v_at,'effective_budget_bytes',v_budget,'maximum_budget_bytes',(p_input->>'maximum_budget')::BIGINT,'database_bytes',v_bytes,'status',v_status,'last_compacted_rows',s.last_compacted_rows,'last_run_at',s.last_run_at,'protected_from',v_cutoff));
 ELSIF p_action<>'storage_retention_run' THEN RAISE EXCEPTION 'unknown retention action';END IF;
 v_slot:=floor((p_input->>'now')::NUMERIC/((p_input->'limits'->>'retention_interval_seconds')::BIGINT*1000))*((p_input->'limits'->>'retention_interval_seconds')::BIGINT*1000);
 IF s.last_run_slot>=v_slot THEN RETURN jsonb_build_object('data',jsonb_build_object('compacted',0,'status','busy','before_bytes',v_bytes,'after_bytes',v_bytes));END IF;
 IF v_status IN('idle','disabled') THEN
  UPDATE storage_retention_state SET active=FALSE,status=v_status,last_compacted_rows=0,last_run_at=v_at,last_run_slot=v_slot WHERE id=1;
  RETURN jsonb_build_object('data',jsonb_build_object('compacted',0,'status',v_status,'before_bytes',v_bytes,'after_bytes',v_bytes));
 END IF;
 v_scan:=(p_input->'limits'->>'retention_scan_rows')::INTEGER;v_batch:=(p_input->'limits'->>'retention_batch_rows')::INTEGER;
 IF v_batch NOT BETWEEN 1 AND 256 OR v_scan NOT BETWEEN v_batch AND 1024 THEN RAISE EXCEPTION 'invalid retention batch';END IF;
 UPDATE storage_retention_state SET active=TRUE,status='reclaiming',last_run_slot=v_slot,last_run_at=v_at WHERE id=1;
 SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.received_at,r.machine_id,r.batch_id),'[]'::JSONB) INTO v_page FROM (
  SELECT b.machine_id,b.batch_id,b.received_at,b.sample_order<v_sample_cutoff AND b.batch_id<>(SELECT batch_id FROM node_usage_batches WHERE machine_id=b.machine_id AND node_id=b.node_id AND epoch=b.epoch ORDER BY sample_order DESC,batch_id DESC LIMIT 1) AS eligible
  FROM node_usage_batches b WHERE b.received_at<v_cutoff AND (b.received_at,b.machine_id,b.batch_id)>(COALESCE(s.scan_received_at,''),COALESCE(s.scan_machine_id,''),COALESCE(s.scan_batch_id,'')) ORDER BY b.received_at,b.machine_id,b.batch_id LIMIT v_scan)r;
 SELECT COALESCE(jsonb_agg(value),'[]'::JSONB) INTO v_candidates FROM (SELECT value FROM jsonb_array_elements(v_page) WHERE (value->>'eligible')::BOOLEAN LIMIT v_batch)r;
 v_scanned:=CASE WHEN jsonb_array_length(v_candidates)=v_batch THEN v_candidates->-1 ELSE v_page->-1 END;
 -- These writes and deletes commit together; the locked policy/state row replaces a cross-request lease.
 INSERT INTO usage_history_boundaries(machine_id,node_id,removed_through) SELECT b.machine_id,b.node_id,max(b.sample_order) FROM node_usage_batches b JOIN jsonb_array_elements(v_candidates)c ON b.machine_id=c->>'machine_id' AND b.batch_id=c->>'batch_id' GROUP BY b.machine_id,b.node_id ON CONFLICT(machine_id,node_id) DO UPDATE SET removed_through=GREATEST(usage_history_boundaries.removed_through,excluded.removed_through);
 INSERT INTO node_usage_receipts(machine_id,batch_id,payload_hash) SELECT b.machine_id,b.batch_id,b.payload_hash FROM node_usage_batches b JOIN jsonb_array_elements(v_candidates)c ON b.machine_id=c->>'machine_id' AND b.batch_id=c->>'batch_id' ON CONFLICT DO NOTHING;
 DELETE FROM node_usage_batches b USING jsonb_array_elements(v_candidates)c WHERE b.machine_id=c->>'machine_id' AND b.batch_id=c->>'batch_id';
 GET DIAGNOSTICS v_compacted=ROW_COUNT;
 v_status:=CASE WHEN v_compacted=0 AND jsonb_array_length(v_page)<v_scan THEN 'protected' ELSE 'reclaiming' END;
 UPDATE storage_retention_state SET status=v_status,last_compacted_rows=v_compacted,scan_received_at=v_scanned->>'received_at',scan_machine_id=v_scanned->>'machine_id',scan_batch_id=v_scanned->>'batch_id' WHERE id=1;
 RETURN jsonb_build_object('data',jsonb_build_object('compacted',v_compacted,'status',v_status,'before_bytes',v_bytes,'after_bytes',pg_database_size(current_database())));
END $fn$;
REVOKE ALL ON usage_history_boundaries,storage_retention_policy,storage_retention_state FROM PUBLIC;
REVOKE ALL ON FUNCTION machine_history_v1(TEXT,JSONB),storage_retention_v1(TEXT,JSONB,TEXT),usage_delete_guard_v1() FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
 EXECUTE format('REVOKE ALL ON usage_history_boundaries,storage_retention_policy,storage_retention_state FROM %I',r);
 EXECUTE format('REVOKE ALL ON FUNCTION machine_history_v1(TEXT,JSONB),storage_retention_v1(TEXT,JSONB,TEXT),usage_delete_guard_v1() FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON usage_history_boundaries,storage_retention_policy,storage_retention_state TO service_role;
 GRANT EXECUTE ON FUNCTION machine_history_v1(TEXT,JSONB),storage_retention_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $$;
