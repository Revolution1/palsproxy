-- Isolated proof only. __SCHEMA__ is an allowlisted test identifier, never user SQL.
CREATE TABLE __SCHEMA__.rpc_state(id INTEGER PRIMARY KEY CHECK(id=1),enabled BOOLEAN NOT NULL,total NUMERIC(38,0) NOT NULL DEFAULT 0) USING heap;
INSERT INTO __SCHEMA__.rpc_state(id,enabled) VALUES(1,true);
CREATE TABLE __SCHEMA__.rpc_receipts(operation_id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,receipt JSONB NOT NULL) USING heap;
CREATE FUNCTION __SCHEMA__.accept_report(p_operation_id TEXT,p_request_hash TEXT,p_delta TEXT,p_fail BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path TO pg_catalog
SET default_transaction_isolation TO 'serializable'
SET statement_timeout TO '8s'
AS $fn$
DECLARE state __SCHEMA__.rpc_state%ROWTYPE; prior __SCHEMA__.rpc_receipts%ROWTYPE; result JSONB; amount NUMERIC(38,0);
BEGIN
 SELECT * INTO STRICT state FROM __SCHEMA__.rpc_state WHERE id=1 FOR UPDATE;
 IF NOT state.enabled THEN RAISE EXCEPTION 'rpc_access_revoked' USING ERRCODE='42501'; END IF;
 IF p_operation_id IS NULL OR length(p_operation_id) NOT BETWEEN 16 AND 128 OR p_request_hash IS NULL OR p_request_hash !~ '^[a-f0-9]{64}$' OR p_delta IS NULL OR p_delta !~ '^[0-9]{1,30}$' THEN
  RAISE EXCEPTION 'rpc_input_invalid' USING ERRCODE='22023';
 END IF;
 SELECT * INTO prior FROM __SCHEMA__.rpc_receipts WHERE operation_id=p_operation_id;
 IF FOUND THEN
  IF prior.request_hash<>p_request_hash THEN RAISE EXCEPTION 'rpc_operation_conflict' USING ERRCODE='22023'; END IF;
  RETURN prior.receipt;
 END IF;
 amount:=p_delta::NUMERIC;
 UPDATE __SCHEMA__.rpc_state SET total=total+amount WHERE id=1 RETURNING jsonb_build_object('operation_id',p_operation_id,'total',total::TEXT,'isolation',current_setting('transaction_isolation')) INTO result;
 INSERT INTO __SCHEMA__.rpc_receipts VALUES(p_operation_id,p_request_hash,result);
 IF p_fail THEN RAISE EXCEPTION 'rpc_forced_failure' USING ERRCODE='P0001'; END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION __SCHEMA__.accept_report(TEXT,TEXT,TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA __SCHEMA__ TO service_role;
GRANT SELECT,UPDATE ON __SCHEMA__.rpc_state TO service_role;
GRANT SELECT,INSERT ON __SCHEMA__.rpc_receipts TO service_role;
GRANT EXECUTE ON FUNCTION __SCHEMA__.accept_report(TEXT,TEXT,TEXT,BOOLEAN) TO service_role;
