CREATE FUNCTION certificate_finalization_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));r JSONB:=(p_input->>'receipt')::JSONB;original JSONB;v_key TEXT;v_next JSONB;v_action TEXT;result JSONB;v_rank INTEGER;v_write BOOLEAN:=COALESCE((p_input->>'write')::BOOLEAN,FALSE) OR p_action NOT IN('certificate_challenge_read','certificate_issuance_read');
BEGIN
 IF p_action IN('certificate_challenge_acceptance','certificate_challenge_valid','certificate_challenge_failed') THEN
  SELECT receipt_json::JSONB INTO original FROM certificate_dns_preparations WHERE request_id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  FOREACH v_key IN ARRAY ARRAY['request_id','claim_id','issuer_id','issuer_origin','account_url','account_key_sha256','csr_sha256','order_url'] LOOP
   IF original->v_key IS DISTINCT FROM r->v_key THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  v_next:=CASE WHEN p_action='certificate_challenge_failed' THEN r->'authorization' ELSE r->'proof' END;
  FOREACH v_key IN ARRAY ARRAY['request_id','machine_id','node_id','node_revision','server_name','order_url','authorization_url'] LOOP
   IF original->'proof'->v_key IS DISTINCT FROM v_next->v_key THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  IF p_action='certificate_challenge_acceptance' THEN
   IF r->'proof' IS DISTINCT FROM original->'proof' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   v_rank:=array_position(ARRAY['submitted','pending','processing','valid'],r->>'acceptance_state')-1;
   UPDATE certificate_challenge_operations SET state=CASE WHEN state IN('authorization_valid','authorization_failed') THEN state WHEN v_rank>0 THEN 'accepted' ELSE state END,acceptance_state=CASE WHEN COALESCE(array_position(ARRAY['submitted','pending','processing','valid'],acceptance_state)-1,-1)<v_rank THEN r->>'acceptance_state' ELSE acceptance_state END,updated_at=v_now WHERE request_id=v_id AND state<>'prepared';
  ELSIF p_action='certificate_challenge_valid' THEN
   IF r->'proof'->>'authorization_state' IS DISTINCT FROM 'valid' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_challenge_operations SET state='authorization_valid',authorization_receipt_json=p_input->>'receipt',updated_at=CASE WHEN state='authorization_valid' THEN updated_at ELSE v_now END WHERE request_id=v_id AND state<>'authorization_failed' AND (state<>'authorization_valid' OR authorization_receipt_json=p_input->>'receipt');
  ELSE
   IF r->'authorization'->>'state' IS DISTINCT FROM 'failed' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_challenge_operations SET state='authorization_failed',failure_receipt_json=CASE WHEN state='authorization_failed' THEN failure_receipt_json ELSE p_input->>'receipt' END,updated_at=CASE WHEN state='authorization_failed' THEN updated_at ELSE v_now END WHERE request_id=v_id AND state IN('prepared','submitted','accepted','authorization_failed');
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='certificate_issuance_record' THEN
  IF r->>'request_id' IS DISTINCT FROM v_id OR r->>'issuance_state' IS DISTINCT FROM 'issued' OR r->'certificate' IS NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE certificate_issuance_operations SET state='issued',receipt_json=p_input->>'receipt',updated_at=CASE WHEN state='issued' THEN updated_at ELSE v_now END WHERE request_id=v_id AND (state='submitted' OR (state='issued' AND receipt_json=p_input->>'receipt')) AND EXISTS(SELECT 1 FROM certificate_orders o JOIN certificate_tasks t ON t.id=o.request_id WHERE o.request_id=v_id AND o.claim_id=r->>'claim_id' AND o.issuer_id=r->>'issuer_id' AND o.issuer_origin=r->>'issuer_origin' AND o.account_url=r->>'account_url' AND o.account_key_sha256=r->>'account_key_sha256' AND o.csr_sha256=r->>'csr_sha256' AND o.order_url=r->>'order_url' AND t.machine_id=r->'certificate'->>'machine_id' AND t.node_id=r->'certificate'->>'node_id' AND t.node_revision=(r->'certificate'->>'node_revision')::BIGINT AND t.server_name=r->'certificate'->>'server_name');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF v_write AND COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND certificate_actor_access_v1(p,t,v_write) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN v_write THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 IF p_action NOT IN('certificate_challenge_read','certificate_issuance_read') AND NOT certificate_task_live_v1(c) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='certificate_challenge_prepare' THEN
  INSERT INTO certificate_challenge_operations(request_id,state,created_at,updated_at) SELECT c.id,'prepared',v_now,v_now FROM certificate_dns_preparations d WHERE d.request_id=c.id AND c.state='csr_ready' AND (d.receipt_json::JSONB->'proof'->>'authorization_state'='valid' OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=c.id AND x.state IN('present','not_required'))) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id;
  v_action:='node.certificate_challenge_prepared';
 ELSIF p_action='certificate_challenge_claim' THEN
  UPDATE certificate_challenge_operations SET state='submitted',acceptance_state='submitted',updated_at=v_now WHERE request_id=v_id AND state='prepared' AND EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=v_id AND x.state='present');
  v_action:='node.certificate_challenge_submitted';
 ELSIF p_action='certificate_challenge_retry' THEN
  IF NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h JOIN certificate_txt_operations x ON x.request_id=h.request_id WHERE h.request_id=v_id AND h.state='submitted' AND x.state='present') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='certificate_issuance_prepare' THEN
  INSERT INTO certificate_issuance_operations(request_id,state,created_at,updated_at) SELECT c.id,'prepared',v_now,v_now WHERE c.state='csr_ready' AND EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=c.id AND h.state='authorization_valid') ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id;
  v_action:='node.certificate_issuance_prepared';
 ELSIF p_action='certificate_issuance_claim' THEN
  UPDATE certificate_issuance_operations SET state='submitted',updated_at=v_now WHERE request_id=v_id AND state='prepared' AND c.state='csr_ready' AND EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=v_id AND h.state='authorization_valid');
  v_action:='node.certificate_issuance_submitted';
 ELSIF p_action='certificate_issuance_retry' THEN
  IF c.state<>'csr_ready' OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i JOIN certificate_challenge_operations h ON h.request_id=i.request_id WHERE i.request_id=v_id AND i.state='submitted' AND h.state='authorization_valid') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action NOT IN('certificate_challenge_read','certificate_issuance_read') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_action IS NOT NULL THEN
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,v_action,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN v_id END);
 END IF;
 IF p_action='certificate_issuance_claim' THEN RETURN jsonb_build_object('data',NULL);END IF;
 IF p_action LIKE 'certificate_challenge_%' THEN
  SELECT to_jsonb(h)||jsonb_build_object('receipt_json',d.receipt_json) INTO result FROM certificate_challenge_operations h JOIN certificate_dns_preparations d ON d.request_id=h.request_id WHERE h.request_id=v_id;
 ELSE
  SELECT to_jsonb(i)||jsonb_build_object('order_url',o.order_url) INTO result FROM certificate_issuance_operations i JOIN certificate_orders o ON o.request_id=i.request_id WHERE i.request_id=v_id;
 END IF;
 IF result IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION certificate_finalization_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_finalization_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_finalization_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_challenge_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.created_at<>OLD.created_at
 OR (OLD.authorization_receipt_json IS NOT NULL AND NEW.authorization_receipt_json IS DISTINCT FROM OLD.authorization_receipt_json)
 OR (OLD.failure_receipt_json IS NOT NULL AND NEW.failure_receipt_json IS DISTINCT FROM OLD.failure_receipt_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state IN ('submitted','authorization_valid','authorization_failed')) OR (OLD.state='submitted' AND NEW.state IN ('accepted','authorization_valid','authorization_failed')) OR (OLD.state='accepted' AND NEW.state IN ('authorization_valid','authorization_failed'))))
 OR (NEW.state='submitted' AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.request_id AND x.state='present')) THEN
 RAISE EXCEPTION 'certificate challenge intent and transitions are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_challenge_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_challenge_immutable BEFORE UPDATE ON certificate_challenge_operations FOR EACH ROW EXECUTE FUNCTION certificate_challenge_immutable_v1();

CREATE FUNCTION certificate_challenge_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'prepared' OR NOT EXISTS(
 SELECT 1 FROM certificate_dns_preparations r WHERE r.request_id=NEW.request_id AND ((r.receipt_json::JSONB #>> '{proof,authorization_state}')='valid'
 OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.request_id AND x.state IN ('present','not_required')))) THEN
 RAISE EXCEPTION 'certificate challenge requires retained DNS evidence' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_challenge_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_challenge_initial BEFORE INSERT ON certificate_challenge_operations FOR EACH ROW EXECUTE FUNCTION certificate_challenge_initial_v1();

CREATE FUNCTION certificate_challenge_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate challenge history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_challenge_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_challenge_preserve BEFORE DELETE ON certificate_challenge_operations FOR EACH ROW EXECUTE FUNCTION certificate_challenge_preserve_v1();

CREATE FUNCTION certificate_issuance_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.created_at<>OLD.created_at
 OR (OLD.receipt_json IS NOT NULL AND NEW.receipt_json IS DISTINCT FROM OLD.receipt_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state='submitted') OR (OLD.state='submitted' AND NEW.state='issued'))) THEN
 RAISE EXCEPTION 'issuance intent and result are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_issuance_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_issuance_immutable BEFORE UPDATE ON certificate_issuance_operations FOR EACH ROW EXECUTE FUNCTION certificate_issuance_immutable_v1();

CREATE FUNCTION certificate_issuance_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'prepared' OR NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=NEW.request_id AND h.state='authorization_valid') THEN
 RAISE EXCEPTION 'issuance requires original verified authorization' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_issuance_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_issuance_initial BEFORE INSERT ON certificate_issuance_operations FOR EACH ROW EXECUTE FUNCTION certificate_issuance_initial_v1();

CREATE FUNCTION certificate_issuance_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'issuance history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_issuance_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_issuance_preserve BEFORE DELETE ON certificate_issuance_operations FOR EACH ROW EXECUTE FUNCTION certificate_issuance_preserve_v1();
