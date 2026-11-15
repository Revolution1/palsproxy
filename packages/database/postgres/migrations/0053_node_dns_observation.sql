CREATE FUNCTION node_dns_state_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_node TEXT:=p_input->>'node_id';v_revision BIGINT;v_expectation BIGINT;result JSONB;v_write BOOLEAN:=p_action IN('node_dns_expectation_save','node_dns_receipt');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN v_write THEN 'machines:write' ELSE 'machines:read' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='node_dns_receipt' THEN
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN n.archived_at IS NULL AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN node_instances n ON n.id=r.resource_id JOIN machines m ON m.id=n.machine_id AND m.owner_id=actor.id WHERE r.id=p_input->>'id' AND r.resource_kind='node';
  RETURN jsonb_build_object('data',result);
 END IF;
 PERFORM m.id FROM machines m JOIN node_instances n ON n.machine_id=m.id WHERE m.id=p_input->>'machine_id' AND n.id=v_node AND m.owner_id=actor.id AND n.archived_at IS NULL AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id)) FOR UPDATE OF m,n;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action IN('node_dns_expectation_save','node_dns_observation_save') THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT max(revision) INTO v_revision FROM node_config_versions WHERE node_id=v_node AND sealed=1;
 SELECT COALESCE((SELECT revision FROM node_dns_expectations WHERE node_id=v_node),1) INTO v_expectation;
 IF p_action='node_dns_state' THEN
  SELECT jsonb_build_object('revision',v_expectation,'bound_revision',e.node_revision,'node_revision',v_revision,'ipv4',COALESCE(e.ipv4,'[]')::JSONB,'ipv6',COALESCE(e.ipv6,'[]')::JSONB,'observation',d.observation::JSONB) INTO result FROM node_instances n LEFT JOIN node_dns_expectations e ON e.node_id=n.id LEFT JOIN node_dns_observations d ON d.node_id=n.id WHERE n.id=v_node;
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='node_dns_observation_save' THEN
  IF v_revision IS DISTINCT FROM (p_input->'observation'->>'node_revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_dns_observations(node_id,machine_id,node_revision,started_at,observation) VALUES(v_node,p_input->>'machine_id',v_revision,p_input->>'started_at',(p_input->'observation')::TEXT) ON CONFLICT(node_id) DO UPDATE SET machine_id=excluded.machine_id,node_revision=excluded.node_revision,started_at=excluded.started_at,observation=excluded.observation WHERE excluded.node_revision>node_dns_observations.node_revision OR excluded.started_at>node_dns_observations.started_at;
 ELSIF p_action='node_dns_expectation_save' THEN
  IF v_revision IS DISTINCT FROM (p_input->'input'->>'node_revision')::BIGINT OR v_expectation IS DISTINCT FROM (p_input->>'revision')::BIGINT OR v_expectation>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(v_node,v_expectation+1,v_revision,(p_input->'input'->'ipv4')::TEXT,(p_input->'input'->'ipv6')::TEXT) ON CONFLICT(node_id) DO UPDATE SET revision=excluded.revision,node_revision=excluded.node_revision,ipv4=excluded.ipv4,ipv6=excluded.ipv6;
  IF p_input->'receipt' IS NOT NULL AND p_input->'receipt'<>'null'::JSONB THEN
   IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'node' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_node THEN RAISE EXCEPTION 'Invalid node receipt' USING ERRCODE='23514';END IF;
   INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','node',v_node,p_input->'receipt'->>'response_json',p_input->'receipt'->>'response_sealed',(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.dns_expectation.updated',v_node,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
 ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION node_dns_state_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION node_dns_state_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION node_dns_state_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
