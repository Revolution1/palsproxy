CREATE FUNCTION certificate_dns_steps_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;x certificate_txt_operations%ROWTYPE;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_cleanup BOOLEAN:=COALESCE((p_input->>'cleanup')::BOOLEAN,FALSE);v_live BOOLEAN;v_cleanup_live BOOLEAN;v_receipt TEXT;v_action TEXT;result JSONB;
BEGIN
 IF p_action='certificate_txt_proof' THEN
  SELECT receipt_json INTO v_receipt FROM certificate_dns_preparations WHERE request_id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',v_receipt::JSONB);
 ELSIF p_action='certificate_txt_present' THEN
  UPDATE certificate_txt_operations SET state='present',record_json=p_input->>'record',updated_at=CASE WHEN state='submitting' THEN v_now ELSE updated_at END WHERE request_id=v_id AND (state='submitting' OR (state='present' AND record_json=p_input->>'record'));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='certificate_txt_cleaned' THEN
  UPDATE certificate_txt_operations SET state='cleaned',updated_at=CASE WHEN state='cleanup_submitting' THEN v_now ELSE updated_at END WHERE request_id=v_id AND state IN('cleanup_submitting','cleaned');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND certificate_actor_access_v1(p,t,CASE WHEN p_action='certificate_txt_operation' THEN COALESCE((p_input->>'write')::BOOLEAN,FALSE) ELSE TRUE END) FOR UPDATE;
 IF NOT FOUND THEN
  IF p_action='certificate_dns_read' THEN RETURN jsonb_build_object('data',NULL);END IF;
  RETURN jsonb_build_object('error',CASE WHEN p_action='certificate_txt_operation' THEN 'not_found' ELSE 'revision_conflict' END);
 END IF;
 v_live:=certificate_task_live_v1(c);
 v_cleanup_live:=EXISTS(SELECT 1 FROM machines m JOIN members owner ON owner.id=c.owner_id JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id AND d.status='active' AND d.revision=c.connection_revision AND d.names::JSONB ? c.server_name) AND NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=c.id AND h.state IN('submitted','accepted'));
 IF COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) AND p_action IN('certificate_dns_prepare','certificate_txt_prepare','certificate_txt_not_required','certificate_txt_claim') AND NOT(p_action='certificate_txt_claim' AND v_cleanup) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action IN('certificate_dns_read','certificate_dns_prepare') THEN
  IF NOT v_live OR c.state<>'csr_ready' THEN RETURN jsonb_build_object(CASE WHEN p_action='certificate_dns_read' THEN 'data' ELSE 'error' END,CASE WHEN p_action='certificate_dns_read' THEN NULL ELSE 'revision_conflict' END);END IF;
  IF p_action='certificate_dns_prepare' THEN
   INSERT INTO certificate_dns_preparations(request_id,receipt_json,created_at) VALUES(v_id,p_input->>'receipt',v_now) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_dns_preparations.receipt_json=excluded.receipt_json;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   v_action:='node.certificate_dns_prepared';
  END IF;
  SELECT jsonb_build_object('receipt',receipt_json::JSONB,'created_at',created_at) INTO result FROM certificate_dns_preparations WHERE request_id=v_id;
 ELSE
  IF p_action='certificate_txt_prepare' THEN
   IF NOT v_live OR c.state<>'csr_ready' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   INSERT INTO certificate_txt_operations(request_id,zone_id,state,created_at,updated_at) SELECT c.id,d.zone_id,'prepared',v_now,v_now FROM dns_connections d JOIN certificate_dns_preparations r ON r.request_id=c.id WHERE d.id=c.connection_id AND d.zone_id=p_input->>'zone_id' AND r.receipt_json::JSONB->'proof'->>'authorization_state'='pending' ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_txt_operations.zone_id=excluded.zone_id;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   v_action:='node.certificate_txt_prepared';
  END IF;
  SELECT * INTO x FROM certificate_txt_operations WHERE request_id=v_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action IN('certificate_txt_authorize','certificate_txt_claim','certificate_txt_not_required') THEN
   IF NOT (CASE WHEN v_cleanup THEN v_cleanup_live ELSE v_live END) OR NOT EXISTS(SELECT 1 FROM dns_connections d WHERE d.id=c.connection_id AND d.zone_id=x.zone_id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='certificate_txt_authorize' THEN RETURN jsonb_build_object('data',NULL);END IF;
   IF p_action='certificate_txt_claim' THEN
    UPDATE certificate_txt_operations SET state=CASE WHEN v_cleanup THEN 'cleanup_submitting' ELSE 'submitting' END,updated_at=v_now WHERE request_id=v_id AND state=CASE WHEN v_cleanup THEN 'present' ELSE 'prepared' END;
    v_action:=CASE WHEN v_cleanup THEN 'node.certificate_txt_cleanup_submitted' ELSE 'node.certificate_txt_submitted' END;
   ELSE
    UPDATE certificate_txt_operations SET state='not_required',updated_at=v_now WHERE request_id=v_id AND state='prepared';
    v_action:='node.certificate_txt_not_required';
   END IF;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  ELSIF p_action NOT IN('certificate_txt_prepare','certificate_txt_operation') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT to_jsonb(op)||jsonb_build_object('machine_id',c.machine_id,'node_id',c.node_id,'connection_id',c.connection_id,'connection_revision',c.connection_revision,'server_name',c.server_name,'receipt_json',r.receipt_json) INTO result FROM certificate_txt_operations op JOIN certificate_dns_preparations r ON r.request_id=op.request_id WHERE op.request_id=v_id;
 END IF;
 IF v_action IS NOT NULL THEN INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,v_action,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN v_id END);END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION certificate_dns_steps_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_dns_steps_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_dns_steps_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_dns_preparations_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.receipt_json<>OLD.receipt_json OR NEW.created_at<>OLD.created_at THEN
 RAISE EXCEPTION 'certificate DNS preparation is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_dns_preparations_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_dns_preparations_immutable BEFORE UPDATE ON certificate_dns_preparations FOR EACH ROW EXECUTE FUNCTION certificate_dns_preparations_immutable_v1();

CREATE FUNCTION certificate_dns_preparations_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NOT EXISTS (
 SELECT 1 FROM certificate_orders o JOIN certificate_tasks c ON c.id=o.request_id
 WHERE o.request_id=NEW.request_id AND o.state='order_known' AND c.state='csr_ready'
 AND (NEW.receipt_json::JSONB #>> '{request_id}')=o.request_id
 AND (NEW.receipt_json::JSONB #>> '{claim_id}')=o.claim_id
 AND (NEW.receipt_json::JSONB #>> '{issuer_id}')=o.issuer_id
 AND (NEW.receipt_json::JSONB #>> '{issuer_origin}')=o.issuer_origin
 AND (NEW.receipt_json::JSONB #>> '{account_url}')=o.account_url
 AND (NEW.receipt_json::JSONB #>> '{account_key_sha256}')=o.account_key_sha256
 AND (NEW.receipt_json::JSONB #>> '{csr_sha256}')=o.csr_sha256
 AND (NEW.receipt_json::JSONB #>> '{order_url}')=o.order_url
 AND (NEW.receipt_json::JSONB #>> '{proof,request_id}')=c.id
 AND (NEW.receipt_json::JSONB #>> '{proof,machine_id}')=c.machine_id
 AND (NEW.receipt_json::JSONB #>> '{proof,node_id}')=c.node_id
 AND (NEW.receipt_json::JSONB #>> '{proof,node_revision}')::BIGINT=c.node_revision
 AND (NEW.receipt_json::JSONB #>> '{proof,server_name}')=c.server_name
 AND (NEW.receipt_json::JSONB #>> '{proof,order_url}')=o.order_url
) THEN
 RAISE EXCEPTION 'certificate DNS preparation requires original order' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_dns_preparations_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_dns_preparations_initial BEFORE INSERT ON certificate_dns_preparations FOR EACH ROW EXECUTE FUNCTION certificate_dns_preparations_initial_v1();

CREATE FUNCTION certificate_dns_preparations_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate DNS preparation is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_dns_preparations_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_dns_preparations_preserve BEFORE DELETE ON certificate_dns_preparations FOR EACH ROW EXECUTE FUNCTION certificate_dns_preparations_preserve_v1();

CREATE FUNCTION certificate_txt_challenge_hold_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state='cleanup_submitting' AND OLD.state<>'cleanup_submitting' AND EXISTS(
 SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=OLD.request_id AND h.state IN ('submitted','accepted')) THEN
 RAISE EXCEPTION 'certificate challenge still requires TXT' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_txt_challenge_hold_v1() FROM PUBLIC;
CREATE TRIGGER certificate_txt_challenge_hold BEFORE UPDATE ON certificate_txt_operations FOR EACH ROW EXECUTE FUNCTION certificate_txt_challenge_hold_v1();

CREATE FUNCTION certificate_txt_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.zone_id<>OLD.zone_id OR NEW.created_at<>OLD.created_at
 OR (OLD.record_json IS NOT NULL AND NEW.record_json IS DISTINCT FROM OLD.record_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state IN ('submitting','not_required')) OR (OLD.state='submitting' AND NEW.state='present') OR (OLD.state='present' AND NEW.state='cleanup_submitting') OR (OLD.state='cleanup_submitting' AND NEW.state='cleaned'))) THEN
 RAISE EXCEPTION 'certificate TXT intent and transitions are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_txt_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_txt_immutable BEFORE UPDATE ON certificate_txt_operations FOR EACH ROW EXECUTE FUNCTION certificate_txt_immutable_v1();

CREATE FUNCTION certificate_txt_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'prepared' OR NOT EXISTS(
 SELECT 1 FROM certificate_dns_preparations r JOIN certificate_tasks c ON c.id=r.request_id JOIN dns_connections d ON d.id=c.connection_id
 WHERE r.request_id=NEW.request_id AND d.zone_id=NEW.zone_id AND (r.receipt_json::JSONB #>> '{proof,authorization_state}')='pending'
) THEN
 RAISE EXCEPTION 'certificate TXT requires original pending proof' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_txt_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_txt_initial BEFORE INSERT ON certificate_txt_operations FOR EACH ROW EXECUTE FUNCTION certificate_txt_initial_v1();

CREATE FUNCTION certificate_txt_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate TXT history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_txt_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_txt_preserve BEFORE DELETE ON certificate_txt_operations FOR EACH ROW EXECUTE FUNCTION certificate_txt_preserve_v1();
