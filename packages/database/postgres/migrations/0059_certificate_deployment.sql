CREATE FUNCTION certificate_deployment_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;result JSONB;v_write BOOLEAN:=COALESCE((p_input->>'write')::BOOLEAN,FALSE) OR p_action='certificate_deployment_select';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action='certificate_machine_observations' THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT jsonb_build_object('runtime',jsonb_build_object('enrollment_state',m.enrollment_state,'desired_revision',m.desired_revision,'last_received_at',m.last_received_at,'heartbeat',m.heartbeat::TEXT,'payload',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id)),
    'nodes',(SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) FROM (SELECT n.id AS node_id,n.name AS node_name,max(v.revision) AS revision FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 WHERE n.machine_id=m.id AND n.archived_at IS NULL GROUP BY n.id ORDER BY n.id LIMIT 100)row))
    INTO result FROM machine_runtime m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=p_input->>'request' AND t.machine_id=p_input->>'machine' AND t.node_id=p_input->>'node' AND certificate_actor_access_v1(p,t,v_write) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='certificate_deployment_select' THEN
  IF COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) OR c.state<>'csr_ready' OR NOT certificate_task_live_v1(c) OR NOT EXISTS(SELECT 1 FROM certificate_receipts WHERE request_id=c.id) OR EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=c.id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=c.machine_id AND revision=(p_input->>'revision')::BIGINT AND revision<9007199254740991 AND desired_revision<9007199254740991;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_deployments(request_id,machine_id,node_id,node_revision,desired_revision,created_at) SELECT c.id,c.machine_id,c.node_id,c.node_revision,m.desired_revision,v_now FROM machines m WHERE m.id=c.machine_id;
  INSERT INTO node_certificate_selections(node_id,request_id) VALUES(c.node_id,c.id) ON CONFLICT(node_id) DO UPDATE SET request_id=excluded.request_id;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_selected',CASE WHEN p->>'kind'='certificate_workflow' THEN c.id ELSE c.node_id END,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN c.id END);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action<>'certificate_deployment_facts' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'received_at',r.received_at,'desired_revision',e.desired_revision,'created_at',e.created_at,'task_state',c.state,'authorization_current',certificate_task_live_v1(c) AND c.state<>'cancelled',
 'order_state',(SELECT state FROM certificate_orders WHERE request_id=c.id),'txt_state',(SELECT state FROM certificate_txt_operations WHERE request_id=c.id),'challenge_state',(SELECT state FROM certificate_challenge_operations WHERE request_id=c.id),'issuance_state',(SELECT state FROM certificate_issuance_operations WHERE request_id=c.id),'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256,
 'enrollment_state',m.enrollment_state,'heartbeat',m.heartbeat::TEXT,'last_received_at',m.last_received_at,'current_desired_revision',m.desired_revision,'presence',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id),'selected',COALESCE(s.request_id=c.id,FALSE),'configuration_current',n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=c.node_revision)
 INTO result FROM machines base JOIN machine_runtime m ON m.id=base.id JOIN node_instances n ON n.id=c.node_id LEFT JOIN certificate_receipts r ON r.request_id=c.id LEFT JOIN certificate_deployments e ON e.request_id=c.id LEFT JOIN node_certificate_selections s ON s.node_id=c.node_id WHERE base.id=c.machine_id;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION certificate_deployment_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_deployment_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_deployment_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_deployment_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.machine_id<>OLD.machine_id OR NEW.node_id<>OLD.node_id OR NEW.node_revision<>OLD.node_revision OR NEW.desired_revision<>OLD.desired_revision OR NEW.created_at<>OLD.created_at THEN
 RAISE EXCEPTION 'certificate deployment is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_deployment_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_deployment_immutable BEFORE UPDATE ON certificate_deployments FOR EACH ROW EXECUTE FUNCTION certificate_deployment_immutable_v1();

CREATE FUNCTION certificate_deployment_original_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM certificate_tasks t JOIN certificate_receipts r ON r.request_id=t.id WHERE t.id=NEW.request_id AND t.machine_id=NEW.machine_id AND t.node_id=NEW.node_id AND t.node_revision=NEW.node_revision) THEN
 RAISE EXCEPTION 'deployment requires original received certificate' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_deployment_original_v1() FROM PUBLIC;
CREATE TRIGGER certificate_deployment_original BEFORE INSERT ON certificate_deployments FOR EACH ROW EXECUTE FUNCTION certificate_deployment_original_v1();

CREATE FUNCTION certificate_deployment_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate deployment history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_deployment_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_deployment_preserve BEFORE DELETE ON certificate_deployments FOR EACH ROW EXECUTE FUNCTION certificate_deployment_preserve_v1();

CREATE FUNCTION certificate_receipt_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.csr_sha256<>OLD.csr_sha256 OR NEW.fingerprint_sha256<>OLD.fingerprint_sha256 OR NEW.received_at<>OLD.received_at THEN
 RAISE EXCEPTION 'certificate receipt is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_receipt_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_receipt_immutable BEFORE UPDATE ON certificate_receipts FOR EACH ROW EXECUTE FUNCTION certificate_receipt_immutable_v1();

CREATE FUNCTION certificate_receipt_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=NEW.request_id AND i.state='issued' AND (i.receipt_json::JSONB #>> '{certificate,csr_sha256}')=NEW.csr_sha256 AND (i.receipt_json::JSONB #>> '{certificate,fingerprint_sha256}')=NEW.fingerprint_sha256) THEN
 RAISE EXCEPTION 'certificate receipt requires original issued result' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_receipt_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_receipt_initial BEFORE INSERT ON certificate_receipts FOR EACH ROW EXECUTE FUNCTION certificate_receipt_initial_v1();

CREATE FUNCTION certificate_receipt_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate receipt history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_receipt_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_receipt_preserve BEFORE DELETE ON certificate_receipts FOR EACH ROW EXECUTE FUNCTION certificate_receipt_preserve_v1();

CREATE FUNCTION certificate_selection_original_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM certificate_deployments d WHERE d.request_id=NEW.request_id AND d.node_id=NEW.node_id) THEN
 RAISE EXCEPTION 'certificate selection requires matching node' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_selection_original_v1() FROM PUBLIC;
CREATE TRIGGER certificate_selection_original BEFORE INSERT ON node_certificate_selections FOR EACH ROW EXECUTE FUNCTION certificate_selection_original_v1();

CREATE FUNCTION certificate_selection_update_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.node_id<>OLD.node_id OR NOT EXISTS(SELECT 1 FROM certificate_deployments d WHERE d.request_id=NEW.request_id AND d.node_id=NEW.node_id) THEN
 RAISE EXCEPTION 'certificate selection requires matching node' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_selection_update_v1() FROM PUBLIC;
CREATE TRIGGER certificate_selection_update BEFORE UPDATE ON node_certificate_selections FOR EACH ROW EXECUTE FUNCTION certificate_selection_update_v1();
