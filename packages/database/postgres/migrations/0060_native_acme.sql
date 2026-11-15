-- Internal ACME journal; service-role only. No public user dispatch endpoint.
CREATE FUNCTION native_acme_v1(p_action TEXT,p JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE i JSONB:=p->'input';r JSONB:=p->'receipt';result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_changed INTEGER:=0;v_kind TEXT:=p->>'kind';
BEGIN
 CASE p_action
 WHEN 'native_order_read' THEN
  SELECT jsonb_build_object('claim_id',claim_id,'input_sha256',input_sha256,'state',state,'order_url',order_url) INTO result FROM certificate_native_orders WHERE request_id=p->>'id';
 WHEN 'native_order_claim' THEN
  INSERT INTO certificate_native_orders(request_id,claim_id,input_sha256,state,created_at,updated_at)
  SELECT o.request_id,o.claim_id,p->>'hash','submitted',v_now,v_now FROM certificate_orders o JOIN certificate_tasks c ON c.id=o.request_id
  WHERE o.request_id=i->>'request_id' AND o.claim_id=i->>'claim_id' AND o.state='submitted'
    AND o.issuer_origin=i->>'issuer_origin' AND o.issuer_id=i->>'issuer_id' AND o.account_url=i->>'account_url' AND o.account_key_sha256=i->>'account_key_sha256'
    AND o.csr_sha256=i->>'csr_sha256' AND c.csr_sha256=i->>'csr_sha256' AND c.machine_id=i->>'machine_id' AND c.node_id=i->>'node_id' AND c.node_revision=(i->>'node_revision')::BIGINT AND c.server_name=i->>'server_name' AND c.state='csr_ready'
  ON CONFLICT(request_id) DO NOTHING;
  GET DIAGNOSTICS v_changed=ROW_COUNT;
  result:=jsonb_build_object('meta',jsonb_build_object('changes',v_changed));
 WHEN 'native_order_record' THEN
  UPDATE certificate_native_orders SET state='order_known',order_url=p->>'orderURL',updated_at=v_now
  WHERE request_id=i->>'request_id' AND claim_id=i->>'claim_id' AND input_sha256=p->>'hash' AND state='submitted';
 WHEN 'native_action_read' THEN
  SELECT jsonb_build_object('input_sha256',input_sha256,'receipt_json',receipt_json) INTO result FROM certificate_native_actions WHERE request_id=p->>'id' AND kind=v_kind;
 WHEN 'native_action_claim' THEN
  INSERT INTO certificate_native_actions(request_id,kind,input_sha256,receipt_json,created_at,updated_at)
  SELECT o.request_id,v_kind,p->>'hash',r::TEXT,v_now,v_now FROM certificate_native_orders o
  WHERE o.request_id=i->>'request_id' AND o.claim_id=i->>'claim_id' AND o.state='order_known' AND o.order_url=r->>'order_url'
  AND ((v_kind='challenge' AND EXISTS(SELECT 1 FROM certificate_challenge_operations s WHERE s.request_id=o.request_id AND s.state='submitted')) OR (v_kind='issuance' AND EXISTS(SELECT 1 FROM certificate_issuance_operations s WHERE s.request_id=o.request_id AND s.state='submitted')))
  ON CONFLICT(request_id,kind) DO NOTHING;
  GET DIAGNOSTICS v_changed=ROW_COUNT;
  result:=jsonb_build_object('meta',jsonb_build_object('changes',v_changed));
 WHEN 'native_action_record' THEN
  UPDATE certificate_native_actions SET receipt_json=r::TEXT,updated_at=v_now
  WHERE request_id=i->>'request_id' AND kind=v_kind AND input_sha256=p->>'hash' AND receipt_json::JSONB->>(CASE WHEN v_kind='challenge' THEN 'acceptance_state' ELSE 'issuance_state' END)='submitted';
 WHEN 'native_admission_read' THEN
  SELECT jsonb_build_object('input_sha256',input_sha256,'trust_sha256',trust_sha256,'state',state,'candidate_json',candidate_json,'anchor_index',anchor_index,'valid_until',valid_until) INTO result FROM certificate_native_admissions WHERE request_id=p->>'id';
 WHEN 'native_admission_retain' THEN
  INSERT INTO certificate_native_admissions(request_id,input_sha256,trust_sha256,state,candidate_json,created_at,updated_at)
  VALUES(i->>'request_id',p->>'inputHash',p->>'trustHash','identity_checked',(p->'candidate')::TEXT,v_now,v_now) ON CONFLICT(request_id) DO NOTHING;
 WHEN 'native_admission_verify' THEN
  UPDATE certificate_native_admissions SET state='verified',valid_until=(p->>'validUntil')::BIGINT,updated_at=v_now
  WHERE request_id=i->>'request_id' AND input_sha256=p->>'inputHash' AND trust_sha256=p->>'trustHash' AND state='identity_checked' AND anchor_index=(p->>'anchorIndex')::INTEGER;
 WHEN 'native_admission_next' THEN
  UPDATE certificate_native_admissions SET anchor_index=anchor_index+1,updated_at=v_now
  WHERE request_id=i->>'request_id' AND input_sha256=p->>'inputHash' AND trust_sha256=p->>'trustHash' AND state='identity_checked' AND anchor_index=(p->>'anchorIndex')::INTEGER;
 ELSE RETURN jsonb_build_object('error','invalid_input');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION native_acme_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION native_acme_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION native_acme_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_native_orders_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'submitted' OR NOT EXISTS(
 SELECT 1 FROM certificate_orders o WHERE o.request_id=NEW.request_id
 AND o.claim_id=NEW.claim_id AND o.state='submitted'
) THEN RAISE EXCEPTION 'native ACME requires original dispatch claim' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_orders_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_orders_initial BEFORE INSERT ON certificate_native_orders FOR EACH ROW EXECUTE FUNCTION certificate_native_orders_initial_v1();

CREATE FUNCTION certificate_native_orders_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.claim_id<>OLD.claim_id
 OR NEW.input_sha256<>OLD.input_sha256 OR NEW.created_at<>OLD.created_at
 OR (OLD.state='order_known' AND NEW.state<>'order_known')
 OR (OLD.order_url IS DISTINCT FROM NULL AND NEW.order_url IS DISTINCT FROM OLD.order_url) THEN RAISE EXCEPTION 'native ACME intent is immutable' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_orders_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_orders_immutable BEFORE UPDATE ON certificate_native_orders FOR EACH ROW EXECUTE FUNCTION certificate_native_orders_immutable_v1();

CREATE FUNCTION certificate_native_orders_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN RAISE EXCEPTION 'native ACME order history is retained' USING ERRCODE='23514';END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_orders_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_orders_preserve BEFORE DELETE ON certificate_native_orders FOR EACH ROW EXECUTE FUNCTION certificate_native_orders_preserve_v1();

CREATE FUNCTION certificate_native_actions_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM certificate_native_orders o WHERE o.request_id=NEW.request_id AND o.state='order_known')
 OR (NEW.kind='challenge' AND ((NEW.receipt_json::JSONB->>'acceptance_state') IS DISTINCT FROM 'submitted'
 OR NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=NEW.request_id AND h.state='submitted')))
 OR (NEW.kind='issuance' AND ((NEW.receipt_json::JSONB->>'issuance_state') IS DISTINCT FROM 'submitted'
 OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=NEW.request_id AND i.state='submitted'))) THEN RAISE EXCEPTION 'native ACME action requires submitted business claim' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_actions_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_actions_initial BEFORE INSERT ON certificate_native_actions FOR EACH ROW EXECUTE FUNCTION certificate_native_actions_initial_v1();

CREATE FUNCTION certificate_native_actions_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.kind<>OLD.kind OR NEW.input_sha256<>OLD.input_sha256 OR NEW.created_at<>OLD.created_at
 OR (NEW.receipt_json<>OLD.receipt_json AND
 CASE OLD.kind WHEN 'challenge' THEN (OLD.receipt_json::JSONB->>'acceptance_state') ELSE (OLD.receipt_json::JSONB->>'issuance_state') END <> 'submitted') THEN RAISE EXCEPTION 'native ACME action intent and result are immutable' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_actions_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_actions_immutable BEFORE UPDATE ON certificate_native_actions FOR EACH ROW EXECUTE FUNCTION certificate_native_actions_immutable_v1();

CREATE FUNCTION certificate_native_actions_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN RAISE EXCEPTION 'native ACME action history is retained' USING ERRCODE='23514';END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_actions_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_actions_preserve BEFORE DELETE ON certificate_native_actions FOR EACH ROW EXECUTE FUNCTION certificate_native_actions_preserve_v1();

CREATE FUNCTION certificate_native_admissions_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'identity_checked' OR NOT EXISTS(
 SELECT 1 FROM certificate_native_actions a JOIN certificate_native_orders o ON o.request_id=a.request_id
 WHERE a.request_id=NEW.request_id AND a.kind='issuance' AND a.input_sha256=NEW.input_sha256
 AND (a.receipt_json::JSONB->>'issuance_state')='submitted' AND o.state='order_known'
 AND o.order_url=(NEW.candidate_json::JSONB->>'order_url')
 AND NEW.request_id=(NEW.candidate_json::JSONB->>'request_id')) THEN RAISE EXCEPTION 'native certificate identity requires original issuance claim' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_admissions_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_admissions_initial BEFORE INSERT ON certificate_native_admissions FOR EACH ROW EXECUTE FUNCTION certificate_native_admissions_initial_v1();

CREATE FUNCTION certificate_native_admissions_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.input_sha256<>OLD.input_sha256 OR NEW.trust_sha256<>OLD.trust_sha256
 OR NEW.candidate_json<>OLD.candidate_json OR NEW.created_at<>OLD.created_at OR OLD.state='verified'
 OR NOT ((NEW.state='verified' AND NEW.valid_until IS DISTINCT FROM NULL AND NEW.anchor_index=OLD.anchor_index)
 OR (NEW.state='identity_checked' AND NEW.valid_until IS NULL AND NEW.anchor_index=OLD.anchor_index+1)) THEN RAISE EXCEPTION 'native certificate admission is immutable' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_admissions_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_admissions_immutable BEFORE UPDATE ON certificate_native_admissions FOR EACH ROW EXECUTE FUNCTION certificate_native_admissions_immutable_v1();

CREATE FUNCTION certificate_native_admissions_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN RAISE EXCEPTION 'native certificate admission history is retained' USING ERRCODE='23514';END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_admissions_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_admissions_preserve BEFORE DELETE ON certificate_native_admissions FOR EACH ROW EXECUTE FUNCTION certificate_native_admissions_preserve_v1();

CREATE FUNCTION certificate_native_issuance_requires_admission_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.kind='issuance' AND (NEW.receipt_json::JSONB->>'issuance_state')='issued'
 AND NOT EXISTS(SELECT 1 FROM certificate_native_admissions c WHERE c.request_id=NEW.request_id AND c.state='verified'
 AND c.input_sha256=NEW.input_sha256 AND c.valid_until>(extract(epoch FROM clock_timestamp())*1000)::BIGINT
 AND c.candidate_json::JSONB=NEW.receipt_json::JSONB->'certificate') THEN RAISE EXCEPTION 'native certificate requires verified original admission' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_native_issuance_requires_admission_v1() FROM PUBLIC;
CREATE TRIGGER certificate_native_issuance_requires_admission BEFORE UPDATE OF receipt_json ON certificate_native_actions FOR EACH ROW EXECUTE FUNCTION certificate_native_issuance_requires_admission_v1();
