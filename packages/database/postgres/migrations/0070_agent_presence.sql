CREATE FUNCTION agent_presence_receive_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_machine TEXT;r machine_runtime%ROWTYPE;v_presence JSONB:=p_input->'presence';
BEGIN
 SELECT m.id INTO v_machine FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=p_input->>'hash' AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active' FOR UPDATE OF m FOR SHARE OF c,owner;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 SELECT * INTO r FROM machine_runtime WHERE id=v_machine;
 IF r.last_received_at IS NULL OR r.last_received_at::TIMESTAMPTZ NOT BETWEEN (p_input->>'received')::TIMESTAMPTZ-INTERVAL '90 seconds' AND (p_input->>'received')::TIMESTAMPTZ OR NOT machine_presence_valid_v1(v_machine,r.heartbeat,v_presence,p_input->>'received') THEN RETURN jsonb_build_object('error','presence_conflict');END IF;
 -- Fill only the exact latest heartbeat; a replay cannot replace its observation.
 IF NOT EXISTS(SELECT 1 FROM machine_heartbeat_journal WHERE machine_id=v_machine AND boot_id=v_presence->>'boot_id' AND sequence=(v_presence->>'sequence')::BIGINT AND (presence_payload IS NULL OR presence_payload=v_presence)) THEN RETURN jsonb_build_object('error','presence_conflict');END IF;
 UPDATE machine_heartbeat_journal SET presence_payload=v_presence,presence_summary=p_input->'summary' WHERE machine_id=v_machine AND boot_id=v_presence->>'boot_id' AND sequence=(v_presence->>'sequence')::BIGINT AND presence_payload IS NULL;
 RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
END $fn$;
REVOKE ALL ON FUNCTION agent_presence_receive_v1(JSONB) FROM PUBLIC;
DO $$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION agent_presence_receive_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION agent_presence_receive_v1(JSONB) TO service_role;END IF;
END $$;
