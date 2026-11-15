CREATE TABLE machines (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 enrollment_state TEXT NOT NULL DEFAULT 'pending' CHECK(enrollment_state IN('pending','paired','revoked')),
 desired_revision INTEGER NOT NULL DEFAULT 0 CHECK(desired_revision>=0),
 created_at TEXT NOT NULL,
 record JSONB NOT NULL DEFAULT '{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}'
);
CREATE TABLE machine_credentials (
 id TEXT PRIMARY KEY,machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,created_at BIGINT NOT NULL,revoked_at BIGINT
);
CREATE TABLE machine_enrollments (
 id TEXT PRIMARY KEY,machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,created_at BIGINT NOT NULL,expires_at BIGINT NOT NULL CHECK(expires_at>created_at),
 consumed_at BIGINT,revoked_at BIGINT,credential_id TEXT REFERENCES machine_credentials(id)
);
CREATE INDEX machine_owner ON machines(owner_id,id);
CREATE INDEX machine_enrollment_machine ON machine_enrollments(machine_id);
CREATE INDEX machine_credential_machine ON machine_credentials(machine_id);
CREATE FUNCTION machine_slots_v1(p_machine TEXT,p_now BIGINT) RETURNS BIGINT LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT count(*) FROM machines m JOIN members owner ON owner.id=m.owner_id WHERE owner.status='active' AND m.id<>p_machine AND (m.enrollment_state='paired' OR (m.enrollment_state='pending' AND EXISTS(SELECT 1 FROM machine_enrollments e WHERE e.machine_id=m.id AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>p_now)))
$$;
CREATE FUNCTION machine_enrollment_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=(p_input->>'now')::BIGINT;v_token TEXT:=p_input->>'token_hash';v_credential TEXT:=p_input->>'credential_hash';v_machine TEXT;v_id TEXT;result JSONB;
BEGIN
 IF v_now IS NULL OR v_now<0 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action='machine_slots' THEN RETURN jsonb_build_object('data',machine_slots_v1(p_input->>'machine',v_now));END IF;
 IF v_token IS NULL OR v_token!~'^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action='machine_enrollment_pending' THEN
  SELECT machine_id INTO v_machine FROM machine_enrollments WHERE token_hash=v_token AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>v_now;
  RETURN jsonb_build_object('data',v_machine);
 END IF;
 IF v_credential IS NULL OR v_credential!~'^[a-f0-9]{64}$' OR v_token=v_credential THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action='machine_enrollment_recover' THEN
  SELECT jsonb_build_object('machine_id',m.id,'credential_id',c.id) INTO result FROM machine_enrollments e JOIN machines m ON m.id=e.machine_id JOIN machine_credentials c ON c.id=e.credential_id AND c.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE e.token_hash=v_token AND c.token_hash=v_credential AND e.consumed_at IS NOT NULL AND e.consumed_at<=v_now AND e.expires_at>v_now AND e.revoked_at IS NULL AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active';
  RETURN jsonb_build_object('data',result);
 ELSIF p_action<>'machine_enrollment_consume' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 -- All future reservation writers share this lock: capacity is global within this deployment.
 PERFORM pg_advisory_xact_lock(hashtextextended(current_schema()||':agent-capacity',0));
 SELECT m.id INTO v_machine FROM machine_enrollments e JOIN machines m ON m.id=e.machine_id JOIN members owner ON owner.id=m.owner_id WHERE e.token_hash=v_token AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.created_at<=v_now AND e.expires_at>v_now AND m.enrollment_state='pending' AND owner.status='active' FOR UPDATE OF e,m,owner;
 IF NOT FOUND OR ((p_input->>'capacity') IS NOT NULL AND machine_slots_v1(v_machine,v_now)>=(p_input->>'capacity')::BIGINT) THEN RETURN jsonb_build_object('error','enrollment_unavailable');END IF;
 v_id:=p_input->>'credential_id';
 INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(v_id,v_machine,v_credential,v_now);
 UPDATE machine_enrollments SET consumed_at=v_now,credential_id=v_id WHERE token_hash=v_token;
 UPDATE machines SET enrollment_state='paired',revision=revision+1 WHERE id=v_machine;
 RETURN jsonb_build_object('data',jsonb_build_object('machine_id',v_machine,'credential_id',v_id));
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('error','enrollment_unavailable');
END $fn$;
REVOKE ALL ON FUNCTION machine_slots_v1(TEXT,BIGINT),machine_enrollment_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON TABLE machines,machine_credentials,machine_enrollments FROM %I',r);EXECUTE format('REVOKE ALL ON FUNCTION machine_slots_v1(TEXT,BIGINT),machine_enrollment_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON machines,machine_credentials,machine_enrollments TO service_role;GRANT EXECUTE ON FUNCTION machine_slots_v1(TEXT,BIGINT),machine_enrollment_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;
