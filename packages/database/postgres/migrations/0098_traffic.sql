CREATE FUNCTION traffic_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; compact BOOLEAN:=(p_input->>'compact')::boolean; result JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 WITH targets AS MATERIALIZED (
 SELECT CASE WHEN p_input->>'machine'='' THEN s.id ELSE x.id END id,x.id machine,(x.owner_id=p->>'id')::int AS owner,
 (x.record::jsonb->>'monthly_traffic_gb')::numeric quota,coalesce((x.record::jsonb->>'reset_day')::int,1) AS reset,
 (SELECT MAX(removed_through) FROM usage_history_boundaries WHERE machine_id=x.id) removed
 FROM machines x LEFT JOIN machine_managed_sources l ON l.machine_id=x.id LEFT JOIN sources s ON s.id=l.source_id AND s.owner_id=x.owner_id
 WHERE x.deleted_at IS NULL AND CASE WHEN p_input->>'machine'='' THEN
 s.kind='managed' AND s.id IN (SELECT jsonb_array_elements_text(p_input->'ids')) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 ELSE x.id=p_input->>'machine' AND x.owner_id=p->>'id' END),
 periods AS (SELECT id,'month' period,p_input->>'month' since FROM targets UNION ALL SELECT id,'day',p_input->>'day' FROM targets
 UNION ALL SELECT id,'cycle',p_input->'cycles'->>(reset-1) FROM targets WHERE owner=1 AND quota>0 AND reset<>1),
 usage AS (
 SELECT t.id,CASE WHEN NOT compact THEN b.node_id END node,j->>'member_id' AS member,r.period,
 sum((j->>'upload_bytes')::numeric)::text up,sum((j->>'download_bytes')::numeric)::text down
 FROM targets t JOIN periods r ON r.id=t.id JOIN node_usage_batches b ON b.machine_id=t.machine AND b.received_at BETWEEN r.since AND (p_input->>'observed')
 CROSS JOIN LATERAL jsonb_array_elements(b.delta_payload) j WHERE t.owner=1 OR j->>'member_id'=p->>'id'
 GROUP BY 1,2,3,4
 UNION ALL SELECT t.id,c.node_id,c.member_id,'lifetime',sum(c.upload_bytes::numeric)::text,sum(c.download_bytes::numeric)::text
 FROM targets t JOIN node_usage_current_counters c ON c.machine_id=t.machine WHERE NOT compact AND (t.owner=1 OR c.member_id=p->>'id') GROUP BY 1,2,3)
 SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) INTO result FROM (
 SELECT t.id,t.owner,CASE WHEN t.owner=1 THEN t.quota END quota,t.reset,t.removed,u.node,u.member,u.period,coalesce(u.up,'0') up,coalesce(u.down,'0') down,n.name,m.display_name display
 FROM targets t LEFT JOIN usage u ON u.id=t.id LEFT JOIN node_instances n ON n.id=u.node LEFT JOIN members m ON m.id=u.member)a;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION traffic_read_v1(JSONB) FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION traffic_read_v1(JSONB) TO service_role; END IF;
END $roles$;
