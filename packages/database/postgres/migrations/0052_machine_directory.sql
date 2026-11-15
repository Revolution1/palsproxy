CREATE FUNCTION machine_directory_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_observed TEXT:=p_input->>'observed';v_stale TEXT:=p_input->>'stale';result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.id),'[]'::JSONB) INTO result FROM(
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.last_received_at,m.heartbeat,m.created_at,m.record,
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
REVOKE ALL ON FUNCTION machine_directory_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_directory_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_directory_v1(JSONB) TO service_role;END IF;
END $roles$;
