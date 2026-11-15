CREATE FUNCTION node_control_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';m machines%ROWTYPE;n node_instances%ROWTYPE;result JSONB;v_write BOOLEAN:=p_action='node_state_set';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,CASE WHEN v_write THEN 'machines:write' ELSE 'machines:read' END)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'machine' AND owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? machines.id)) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN v_write THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT * INTO n FROM node_instances WHERE id=p_input->>'node' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN v_write THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 IF v_write THEN
  IF n.archived_at IS NOT NULL OR m.revision<>(p_input->>'machine_revision')::BIGINT OR m.desired_revision>=9007199254740991 OR NOT(m.enrollment_state='paired' OR ((p_input->>'paused')::BOOLEAN AND m.enrollment_state='revoked')) OR (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) IS DISTINCT FROM (p_input->>'node_revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE node_instances SET paused=CASE WHEN (p_input->>'paused')::BOOLEAN THEN 1 ELSE 0 END WHERE id=n.id;
  UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=n.id);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',p->>'id',CASE WHEN (p_input->>'paused')::BOOLEAN THEN 'node.paused' ELSE 'node.resumed' END,n.id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
 ELSIF p_action<>'node_health_read' THEN RAISE EXCEPTION 'unknown node action';END IF;
 SELECT jsonb_build_object('enrollment_state',runtime.enrollment_state,'desired_revision',runtime.desired_revision,'heartbeat',runtime.heartbeat::TEXT,'last_received_at',runtime.last_received_at,'node_id',n.id,'protocol',n.protocol,'paused',n.paused,'archived_at',n.archived_at,'revision',(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1),'payload',s.payload::TEXT,'dns_observation',d.observation::TEXT,'expected_revision',e.node_revision,'expected_ipv4',e.ipv4::TEXT,'expected_ipv6',e.ipv6::TEXT) INTO result FROM machine_runtime runtime LEFT JOIN machine_presence_runtime s ON s.machine_id=runtime.id LEFT JOIN node_dns_observations d ON d.node_id=n.id LEFT JOIN node_dns_expectations e ON e.node_id=n.id WHERE runtime.id=m.id;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION node_control_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION node_control_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION node_control_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $$;

CREATE OR REPLACE FUNCTION machine_directory_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_observed TEXT:=p_input->>'observed';v_stale TEXT:=p_input->>'stale';result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.id),'[]'::JSONB) INTO result FROM(
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat::TEXT AS heartbeat,m.created_at,m.record,
 (SELECT jsonb_build_object('current',count(*) FILTER(WHERE archived_at IS NULL),'paused',count(*) FILTER(WHERE archived_at IS NULL AND paused=1),'archived',count(archived_at)) FROM node_instances WHERE machine_id=m.id) AS node_counts,
 (SELECT jsonb_build_object('boot_id',payload::JSONB->'boot_id','sequence',payload::JSONB->'sequence','applied_revision',payload::JSONB->'applied_revision','sampled_at',payload::JSONB->'sampled_at')::TEXT FROM machine_presence_runtime WHERE machine_id=m.id) AS summary_snapshot,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('paused',n.paused,'tls_required',COALESCE(metadata.tls_required,CASE WHEN n.protocol='shadowsocks' THEN 0 WHEN n.protocol IN('http','socks') THEN NULL ELSE 1 END),'revision',(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1),'reported_revision',observation.value->'revision','certificate',observation.value->'certificate')),'[]'::JSONB)::TEXT FROM node_instances n LEFT JOIN node_connection_metadata metadata ON metadata.node_id=n.id LEFT JOIN machine_presence_runtime presence ON presence.machine_id=n.machine_id LEFT JOIN LATERAL jsonb_array_elements(presence.payload::JSONB->'nodes') observation ON observation.value->>'node_id'=n.id WHERE n.machine_id=m.id AND n.archived_at IS NULL) AS summary_nodes
 FROM machine_runtime m WHERE m.owner_id=actor.id
 AND CASE WHEN p_input->>'id' IS NOT NULL THEN m.id=p_input->>'id' ELSE m.id>COALESCE(p_input->>'cursor','') END
 AND strpos(lower(m.name),lower(COALESCE(p_input->'filters'->>'q','')))>0
 AND (COALESCE(p_input->'filters'->>'connection','all')='all' OR CASE WHEN m.enrollment_state<>'paired' THEN m.enrollment_state WHEN m.last_received_at IS NULL OR m.last_received_at>v_observed THEN 'unknown' WHEN m.last_received_at<v_stale THEN 'stale' ELSE 'connected' END=p_input->'filters'->>'connection')
 AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id))
 ORDER BY m.id LIMIT 51
 )row;
 RETURN jsonb_build_object('data',result);
END $fn$;
