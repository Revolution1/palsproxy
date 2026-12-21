-- Keep the runtime revision pinned to its certificate, DNS and credentials.
CREATE FUNCTION node_rename_v1(p_action text, p_input jsonb, p_request_id text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE
  actor members%ROWTYPE;
  machine text := p_input->>'machine_id';
  node text := p_input->>'node_id';
  new_name text := btrim(p_input->>'name');
BEGIN
  IF p_action IS DISTINCT FROM 'node_rename' OR new_name IS NULL
     OR length(new_name) NOT BETWEEN 1 AND 80 THEN
    RETURN jsonb_build_object('error','invalid_input');
  END IF;
  SELECT * INTO actor FROM business_actor_v1(p_input->'principal',
    floor(extract(epoch FROM clock_timestamp()))::bigint, 'machines:write', 'machines', machine);
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;

  PERFORM 1 FROM machines m WHERE m.id=machine AND m.owner_id=actor.id
    AND m.revision=(p_input->>'machine_revision')::bigint
    AND m.enrollment_state='paired' AND m.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;

  UPDATE node_instances n SET name=new_name
    WHERE n.id=node AND n.machine_id=machine AND n.archived_at IS NULL
      AND (SELECT max(v.revision) FROM node_config_versions v WHERE v.node_id=n.id)
          =(p_input->>'node_revision')::bigint;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  IF (p_input->>'node_revision')::bigint = 1 THEN
    UPDATE operation_receipts SET response_sealed=NULL WHERE resource_kind='node' AND resource_id=node;
  END IF;
  UPDATE sources SET revision=revision+1
    WHERE id IN (SELECT source_id FROM source_managed_nodes WHERE node_id=node);
  UPDATE machines SET revision=revision+1 WHERE id=machine;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id)
    VALUES(p_input->>'audit_id',actor.id,'node.renamed',node,
      to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',NULL);
END $fn$;

REVOKE ALL ON FUNCTION node_rename_v1(text,jsonb,text) FROM PUBLIC;
DO $roles$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    GRANT EXECUTE ON FUNCTION node_rename_v1(text,jsonb,text) TO service_role;
  END IF;
END $roles$;
