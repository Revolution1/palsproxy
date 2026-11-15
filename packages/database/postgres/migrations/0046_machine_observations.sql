-- One append-only observation stores heartbeat and optional presence together.
CREATE TABLE machine_heartbeat_boots (
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 boot_id TEXT NOT NULL,generation BIGINT NOT NULL CHECK(generation>0),
 PRIMARY KEY(machine_id,boot_id),UNIQUE(machine_id,generation)
);
CREATE TABLE machine_heartbeat_journal (
 machine_id TEXT NOT NULL,received_at TEXT NOT NULL,generation BIGINT NOT NULL,
 sequence BIGINT NOT NULL CHECK(sequence>0),boot_id TEXT NOT NULL,payload JSONB NOT NULL,
 presence_payload JSONB,presence_summary JSONB,
 PRIMARY KEY(machine_id,received_at,generation,sequence),
 FOREIGN KEY(machine_id,generation) REFERENCES machine_heartbeat_boots(machine_id,generation) ON DELETE CASCADE,
 CHECK(payload->>'boot_id' IS NOT DISTINCT FROM boot_id AND (payload->>'sequence')::BIGINT IS NOT DISTINCT FROM sequence),
 CHECK(presence_payload IS NULL OR (presence_payload->>'boot_id' IS NOT DISTINCT FROM boot_id AND (presence_payload->>'sequence')::BIGINT IS NOT DISTINCT FROM sequence AND presence_payload->>'applied_revision' IS NOT DISTINCT FROM payload->>'applied_revision')),
 CHECK((presence_payload IS NULL)=(presence_summary IS NULL))
);
CREATE VIEW machine_runtime AS SELECT m.*,h.payload AS heartbeat,h.received_at AS last_received_at FROM machines m LEFT JOIN LATERAL (
 SELECT payload,received_at FROM machine_heartbeat_journal j WHERE j.machine_id=m.id ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1
)h ON TRUE;
CREATE VIEW machine_presence_runtime AS SELECT m.id AS machine_id,j.boot_id,j.sequence,j.presence_payload AS payload,j.received_at FROM machines m CROSS JOIN LATERAL (
 SELECT boot_id,sequence,presence_payload,received_at FROM machine_heartbeat_journal WHERE machine_id=m.id AND presence_payload IS NOT NULL ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1
)j;
REVOKE ALL ON machine_heartbeat_boots,machine_heartbeat_journal,machine_runtime,machine_presence_runtime FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON machine_heartbeat_boots,machine_heartbeat_journal,machine_runtime,machine_presence_runtime FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON machine_heartbeat_boots,machine_heartbeat_journal TO service_role;GRANT SELECT ON machine_runtime,machine_presence_runtime TO service_role;END IF;
END $roles$;
CREATE INDEX heartbeat_journal_retention ON machine_heartbeat_journal(received_at);
CREATE INDEX heartbeat_presence_head ON machine_heartbeat_journal(machine_id,received_at,generation,sequence) WHERE presence_payload IS NOT NULL;
CREATE FUNCTION machine_identity_v1(p_hash TEXT) RETURNS TABLE(credential_id TEXT,machine_id TEXT,owner_id TEXT) LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT c.id,m.id,m.owner_id FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=p_hash AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active'
$$;
CREATE FUNCTION machine_heartbeat_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_machine TEXT;v_payload JSONB:=p_input->'report';v_received TEXT:=p_input->>'received_at';v_boot TEXT:=v_payload->>'boot_id';v_sequence BIGINT:=(v_payload->>'sequence')::BIGINT;v_generation BIGINT;v_latest BIGINT;v_head machine_heartbeat_journal%ROWTYPE;
BEGIN
 IF p_input->>'token_hash' IS NULL OR p_input->>'token_hash'!~'^[a-f0-9]{64}$' OR v_boot IS NULL OR v_sequence IS NULL OR v_sequence<1 OR v_received IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT m.id INTO v_machine FROM machine_credentials c JOIN machines m ON m.id=c.machine_id JOIN members owner ON owner.id=m.owner_id WHERE c.token_hash=p_input->>'token_hash' AND c.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active' FOR UPDATE OF m FOR SHARE OF c,owner;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 SELECT * INTO v_head FROM machine_heartbeat_journal WHERE machine_id=v_machine ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1;
 IF v_head.received_at>v_received THEN RETURN jsonb_build_object('data',jsonb_build_object('accepted',FALSE));END IF;
 SELECT generation INTO v_generation FROM machine_heartbeat_boots WHERE machine_id=v_machine AND boot_id=v_boot;
 SELECT COALESCE(MAX(generation),0) INTO v_latest FROM machine_heartbeat_boots WHERE machine_id=v_machine;
 IF v_generation IS NULL THEN
  v_generation:=v_latest+1;v_latest:=v_generation;

 END IF;
 IF v_generation<>v_latest OR (v_head.boot_id=v_boot AND v_sequence<=v_head.sequence) THEN RETURN jsonb_build_object('data',jsonb_build_object('accepted',FALSE));END IF;
 IF p_input->'presence' IS NOT NULL AND p_input->'presence'<>'null'::JSONB AND NOT machine_presence_valid_v1(v_machine,v_payload,p_input->'presence',v_received) THEN RETURN jsonb_build_object('error','presence_conflict');END IF;
 INSERT INTO machine_heartbeat_boots VALUES(v_machine,v_boot,v_generation) ON CONFLICT(machine_id,boot_id) DO NOTHING;
 INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload,presence_payload,presence_summary) VALUES(v_machine,v_received,v_generation,v_sequence,v_boot,v_payload,NULLIF(p_input->'presence','null'::JSONB),NULLIF(p_input->'presence_summary','null'::JSONB));
 RETURN jsonb_build_object('data',jsonb_build_object('accepted',TRUE));
END $fn$;
REVOKE ALL ON FUNCTION machine_identity_v1(TEXT),machine_heartbeat_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_identity_v1(TEXT),machine_heartbeat_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_identity_v1(TEXT),machine_heartbeat_v1(JSONB) TO service_role;END IF;
END $roles$;
