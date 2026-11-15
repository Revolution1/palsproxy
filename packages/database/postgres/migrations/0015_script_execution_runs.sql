-- Operational metadata only. Script source, arguments, nodes and errors are not stored.
CREATE TABLE script_execution_runs (
 id TEXT PRIMARY KEY,
 started_at BIGINT NOT NULL,
 finished_at BIGINT,
 state TEXT NOT NULL CHECK(state IN ('running','succeeded','failed')),
 error_code TEXT
) USING heap;
CREATE INDEX script_execution_runs_time ON script_execution_runs(started_at);
CREATE FUNCTION script_execution_v1(p_action TEXT,p_input JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_input->>'id' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 CASE p_action
 WHEN 'script_execution_start' THEN
  IF (p_input->>'cleanup_rows')::INTEGER IS NULL OR (p_input->>'cleanup_rows')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM script_execution_runs WHERE id IN(SELECT id FROM script_execution_runs WHERE started_at<v_now-604800 ORDER BY started_at,id LIMIT (p_input->>'cleanup_rows')::INTEGER);
  INSERT INTO script_execution_runs(id,started_at,state) VALUES(p_input->>'id',v_now,'running');
 WHEN 'script_execution_finish' THEN
  IF jsonb_typeof(p_input->'failed') IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE script_execution_runs SET state=CASE WHEN (p_input->>'failed')::BOOLEAN THEN 'failed' ELSE 'succeeded' END,finished_at=v_now,error_code=CASE WHEN (p_input->>'failed')::BOOLEAN THEN 'script_execution_failed' ELSE NULL END WHERE id=p_input->>'id' AND state='running';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION script_execution_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION script_execution_v1(TEXT,JSONB) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON script_execution_runs TO service_role;
  GRANT EXECUTE ON FUNCTION script_execution_v1(TEXT,JSONB) TO service_role;
 END IF;
END $roles$;
