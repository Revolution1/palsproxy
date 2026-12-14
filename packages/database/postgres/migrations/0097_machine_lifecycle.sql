ALTER TABLE machines ADD COLUMN deleted_at TEXT, ADD COLUMN reset_generation BIGINT NOT NULL DEFAULT 0;

CREATE OR REPLACE VIEW machine_runtime AS
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.created_at,m.record,h.payload AS heartbeat,h.received_at AS last_received_at
 FROM machines m LEFT JOIN LATERAL (
 SELECT payload,received_at FROM machine_heartbeat_journal j WHERE j.machine_id=m.id AND j.generation>m.reset_generation ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1
 ) h ON TRUE WHERE m.deleted_at IS NULL;
CREATE OR REPLACE VIEW machine_presence_runtime AS
 SELECT m.id AS machine_id,j.boot_id,j.sequence,j.presence_payload AS payload,j.received_at FROM machines m CROSS JOIN LATERAL (
 SELECT boot_id,sequence,presence_payload,received_at FROM machine_heartbeat_journal WHERE machine_id=m.id AND generation>m.reset_generation AND presence_payload IS NOT NULL ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1
 )j WHERE m.deleted_at IS NULL;

CREATE FUNCTION machine_lifecycle_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE actor members%ROWTYPE; m machines%ROWTYPE; impact JSONB; v_action TEXT;
 v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 stamp TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p_input->'principal',v_now,'authenticated','machines',p_input->>'id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'id' AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR (p_action<>'machine_delete_impact' AND m.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER)
 THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
 IF p_action IN ('machine_delete','machine_delete_impact') THEN
  PERFORM 1 FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL FOR UPDATE;
  WITH active AS (SELECT id FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL)
  SELECT jsonb_build_object('machine_revision',m.revision,'nodes',(SELECT count(*) FROM active),
   'subscriptions',(SELECT count(DISTINCT sub.id) FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) i
    WHERE i->>'source_id' IN (SELECT source_id FROM machine_managed_sources WHERE machine_id=m.id)),
   'dns_nodes',(SELECT count(*) FROM active n WHERE EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=n.id) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state='configured')),
   'dns_pending',EXISTS(SELECT 1 FROM active n WHERE EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN ('confirmed','cancelled')) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN ('pending','submitting','unconfirmed','cleaning'))))
  INTO impact;
  IF p_action='machine_delete_impact' THEN RETURN jsonb_build_object('data',impact); END IF;
  IF (impact->>'dns_pending')::BOOLEAN OR impact IS DISTINCT FROM p_input->'impact' THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason)
   SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,v_now,'node_archived' FROM node_domain_bindings WHERE node_id IN(SELECT id FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL);
  DELETE FROM node_domain_bindings WHERE node_id IN(SELECT id FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL);
  UPDATE sources SET revision=revision+1,deleted_at=stamp WHERE kind='managed' AND owner_id=actor.id AND id IN(SELECT source_id FROM machine_managed_sources WHERE machine_id=m.id);
  DELETE FROM source_managed_nodes WHERE node_id IN(SELECT id FROM node_instances WHERE machine_id=m.id);
  UPDATE node_instances SET archived_at=stamp WHERE machine_id=m.id AND archived_at IS NULL;
  DELETE FROM node_listeners WHERE machine_id=m.id;
  v_action:='machine.deleted';
 ELSIF p_action='machine_reset_pairing' AND m.enrollment_state IN ('paired','revoked') THEN
  v_action:='machine.pairing_reset';
 ELSE RETURN jsonb_build_object('error','revision_conflict'); END IF;
 UPDATE machine_credentials SET revoked_at=v_now WHERE machine_id=m.id AND revoked_at IS NULL;
 UPDATE machine_enrollments SET revoked_at=v_now WHERE machine_id=m.id AND revoked_at IS NULL;
 UPDATE machines SET revision=revision+1,
  enrollment_state=CASE WHEN p_action='machine_delete' THEN 'revoked' ELSE 'pending' END,
  deleted_at=CASE WHEN p_action='machine_delete' THEN stamp END,
  reset_generation=COALESCE((SELECT max(generation) FROM machine_heartbeat_boots WHERE machine_id=m.id),0)
 WHERE id=m.id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,v_action,m.id,stamp,p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION machine_lifecycle_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_lifecycle_v1(TEXT,JSONB,TEXT) TO service_role; END IF;
END $roles$;
