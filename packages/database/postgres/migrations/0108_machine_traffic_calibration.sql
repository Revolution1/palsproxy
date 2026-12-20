-- Provider readings are private. Never copy them to the shared source record.
CREATE TABLE machine_traffic_calibrations (
 machine_id TEXT PRIMARY KEY REFERENCES machines(id) ON DELETE CASCADE,
 period_start TEXT NOT NULL, calibrated_at TEXT NOT NULL,
 used_bytes TEXT NOT NULL CHECK (used_bytes ~ '^(0|[1-9][0-9]{0,18})$' AND used_bytes::numeric<=9223372036854775807)
);

CREATE FUNCTION reset_machine_calibration_v1() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 DELETE FROM machine_traffic_calibrations WHERE machine_id=NEW.id;
 RETURN NEW;
END $fn$;
CREATE TRIGGER reset_machine_calibration AFTER UPDATE OF record ON machines FOR EACH ROW
 WHEN (coalesce((NEW.record::jsonb->>'reset_day')::int,1)<>coalesce((OLD.record::jsonb->>'reset_day')::int,1)
 OR coalesce(NEW.record::jsonb->>'billing_direction','unknown')<>coalesce(OLD.record::jsonb->>'billing_direction','unknown')
 OR coalesce((NEW.record::jsonb->>'monthly_traffic_gb')::numeric,0)<=0)
 EXECUTE FUNCTION reset_machine_calibration_v1();

CREATE FUNCTION machine_calibrate_v1(p_action text,p_input jsonb,p_request_id text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE; v_id text:=p_input->>'id';
BEGIN
 IF p_action IS DISTINCT FROM 'machine_calibrate' OR NOT (p_input ? 'used_bytes') THEN
  RETURN jsonb_build_object('error','invalid_input');
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p_input->'principal',floor(extract(epoch FROM clock_timestamp()))::bigint,'machines:write','machines',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 UPDATE machines SET revision=revision+1
 WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL AND revision=(p_input->>'revision')::int;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
 IF p_input->>'used_bytes' IS NULL THEN
  DELETE FROM machine_traffic_calibrations WHERE machine_id=v_id;
 ELSE
  INSERT INTO machine_traffic_calibrations(machine_id,period_start,calibrated_at,used_bytes)
  VALUES(v_id,p_input->>'period_start',p_input->>'calibrated_at',p_input->>'used_bytes')
  ON CONFLICT(machine_id) DO UPDATE SET period_start=excluded.period_start,
   calibrated_at=excluded.calibrated_at,used_bytes=excluded.used_bytes;
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id)
 VALUES(p_input->>'audit_id',actor.id,'machine.traffic_calibrated',v_id,p_input->>'calibrated_at',p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON machine_traffic_calibrations FROM PUBLIC;
REVOKE ALL ON FUNCTION machine_calibrate_v1(text,jsonb,text),reset_machine_calibration_v1() FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON machine_traffic_calibrations TO service_role;
  GRANT EXECUTE ON FUNCTION machine_calibrate_v1(text,jsonb,text) TO service_role;
 END IF;
END $roles$;

CREATE OR REPLACE FUNCTION traffic_read_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; compact BOOLEAN:=(p_input->>'compact')::boolean; result JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 WITH targets AS MATERIALIZED (
 SELECT CASE WHEN p_input->>'machine'='' THEN s.id ELSE x.id END id,x.id machine,x.revision,
 CASE WHEN x.record::jsonb->>'billing_direction'='both' THEN 2 ELSE 1 END multiplier,c.calibrated_at,c.used_bytes calibrated_bytes,(x.owner_id=p->>'id')::int AS owner,
 (x.record::jsonb->>'monthly_traffic_gb')::numeric quota,coalesce((x.record::jsonb->>'reset_day')::int,1) AS reset,
 (SELECT MAX(removed_through) FROM usage_history_boundaries WHERE machine_id=x.id) removed
 FROM machines x LEFT JOIN machine_traffic_calibrations c ON c.machine_id=x.id
 AND c.period_start=p_input->'cycles'->>(coalesce((x.record::jsonb->>'reset_day')::int,1)-1)
 LEFT JOIN machine_managed_sources l ON l.machine_id=x.id LEFT JOIN sources s ON s.id=l.source_id AND s.owner_id=x.owner_id
 WHERE x.deleted_at IS NULL AND CASE WHEN p_input->>'machine'='' THEN
 s.kind='managed' AND s.id IN (SELECT jsonb_array_elements_text(p_input->'ids')) AND source_visible_v1(s,p->>'id',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 ELSE x.id IN (SELECT jsonb_array_elements_text(p_input->'ids')) AND x.owner_id=p->>'id' END),
 periods AS (SELECT id,'month' period,p_input->>'month' since FROM targets UNION ALL SELECT id,'day',p_input->>'day' FROM targets
 UNION ALL SELECT id,'cycle',coalesce(calibrated_at,p_input->'cycles'->>(reset-1)) FROM targets WHERE owner=1 AND quota>0 AND (reset<>1 OR calibrated_at IS NOT NULL)),
 usage AS (
 SELECT t.id,CASE WHEN NOT compact THEN b.node_id END node,j->>'member_id' AS member,r.period,
 sum((j->>'upload_bytes')::numeric)::text up,sum((j->>'download_bytes')::numeric)::text down
 FROM targets t JOIN periods r ON r.id=t.id JOIN node_usage_batches b ON b.machine_id=t.machine AND b.received_at BETWEEN r.since AND (p_input->>'observed')
 AND (r.period<>'cycle' OR t.calibrated_at IS NULL OR b.received_at>t.calibrated_at)
 CROSS JOIN LATERAL jsonb_array_elements(b.delta_payload) j WHERE t.owner=1 OR j->>'member_id'=p->>'id'
 GROUP BY 1,2,3,4
 UNION ALL SELECT t.id,c.node_id,c.member_id,'lifetime',sum(c.upload_bytes::numeric)::text,sum(c.download_bytes::numeric)::text
 FROM targets t JOIN node_usage_current_counters c ON c.machine_id=t.machine WHERE NOT compact AND (t.owner=1 OR c.member_id=p->>'id') GROUP BY 1,2,3)
 SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) INTO result FROM (
 SELECT t.id,t.owner,t.revision,t.multiplier,CASE WHEN t.owner=1 THEN t.calibrated_at END calibrated_at,
 CASE WHEN t.owner=1 THEN t.calibrated_bytes END calibrated_bytes,CASE WHEN t.owner=1 THEN t.quota END quota,t.reset,t.removed,u.node,u.member,u.period,coalesce(u.up,'0') up,coalesce(u.down,'0') down,n.name,m.display_name display
 FROM targets t LEFT JOIN usage u ON u.id=t.id LEFT JOIN node_instances n ON n.id=u.node LEFT JOIN members m ON m.id=u.member)a;
 RETURN jsonb_build_object('data',result);
END $fn$;
