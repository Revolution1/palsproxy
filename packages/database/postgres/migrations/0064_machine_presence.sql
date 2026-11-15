-- Read latest Agent observations without adding another mutable status table.
CREATE FUNCTION machine_presence_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; runtime JSONB; rows JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT jsonb_build_object('enrollment_state',m.enrollment_state,'desired_revision',m.desired_revision,'last_received_at',m.last_received_at,'heartbeat',m.heartbeat::TEXT,'payload',s.payload::TEXT)
 INTO runtime FROM machine_runtime m LEFT JOIN machine_presence_runtime s ON s.machine_id=m.id
 WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id));
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.node_id,r.member_id),'[]'::JSONB) INTO rows FROM (
 SELECT n.id AS node_id,n.name AS node_name,u.id AS member_id,u.display_name,(j->>'active_ips')::INTEGER AS active_ips
 FROM machine_presence_runtime s CROSS JOIN LATERAL jsonb_array_elements(s.payload->'nodes') v CROSS JOIN LATERAL jsonb_array_elements(v->'members') j
 JOIN node_instances n ON n.id=v->>'node_id' AND n.machine_id=s.machine_id AND n.archived_at IS NULL
 JOIN members u ON u.id=j->>'member_id' AND u.status='active'
 WHERE s.machine_id=p_input->>'machine' AND (p_input->>'node_id'='' OR n.id=p_input->>'node_id')
 AND (n.id>p_input->>'node' OR (n.id=p_input->>'node' AND u.id>p_input->>'member'))
 AND EXISTS(SELECT 1 FROM node_version_members g WHERE g.node_id=n.id AND g.member_id=u.id AND g.revision=(v->>'revision')::BIGINT)
 ORDER BY n.id,u.id LIMIT 51)r;
 RETURN jsonb_build_object('data',jsonb_build_object('runtime',runtime,'rows',rows));
END $fn$;
REVOKE ALL ON FUNCTION machine_presence_read_v1(JSONB) FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_presence_read_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_presence_read_v1(JSONB) TO service_role;END IF;
END $$;
