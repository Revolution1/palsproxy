CREATE OR REPLACE FUNCTION agent_audience_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_machine machines%ROWTYPE;c JSONB;v_expected JSONB;v_revision BIGINT;v_now TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 IF p_action='managed_audience' THEN RETURN jsonb_build_object('data',managed_node_audience_v1(p_input->>'node_id'));END IF;
 IF p_action NOT IN('agent_audience_assert','agent_audience_apply') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT m.* INTO v_machine FROM machines m JOIN machine_credentials credential ON credential.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE credential.token_hash=p_input->>'hash' AND credential.revoked_at IS NULL AND owner.status='active' AND m.enrollment_state='paired' AND m.id=p_input->>'machine_id' AND m.revision=(p_input->>'revision')::BIGINT FOR UPDATE OF m FOR SHARE OF credential,owner;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='agent_audience_assert' THEN
  FOR c IN SELECT value FROM jsonb_array_elements(p_input->'audiences') LOOP
   SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(c->'members');
   IF managed_node_audience_v1(c->>'node_id')<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  INSERT INTO node_connection_metadata(node_id,tls_required) SELECT n.id,CASE WHEN (x->>'tls_required')::BOOLEAN THEN 1 ELSE 0 END FROM jsonb_array_elements(p_input->'metadata') x JOIN node_instances n ON n.id=x->>'node_id' WHERE n.machine_id=v_machine.id AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(x->>'revision')::BIGINT ON CONFLICT(node_id) DO NOTHING;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF jsonb_typeof(p_input->'changes') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'changes') NOT BETWEEN 1 AND 100 OR v_machine.desired_revision>=9007199254740991 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF (SELECT count(DISTINCT x->>'node_id') FROM jsonb_array_elements(p_input->'changes') x)<>jsonb_array_length(p_input->'changes') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 -- Validate the entire batch before its first write.
 FOR c IN SELECT value FROM jsonb_array_elements(p_input->'changes') LOOP
  v_revision:=(c->>'revision')::BIGINT;
  IF NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.id=c->>'node_id' AND n.machine_id=v_machine.id AND n.sharing_managed=1 AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=v_revision) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(COALESCE(c->'desired_members',c->'members'));
  IF managed_node_audience_v1(c->>'node_id')<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(c->'members') x WHERE NOT v_expected ? x) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 END LOOP;
 FOR c IN SELECT value FROM jsonb_array_elements(p_input->'changes') LOOP
  v_revision:=(c->>'revision')::BIGINT+1;
  INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(c->>'node_id',v_machine.id,v_revision,c->>'ciphertext',v_now);
  INSERT INTO node_version_members(node_id,revision,member_id) SELECT c->>'node_id',v_revision,value FROM jsonb_array_elements_text(c->'members');
  UPDATE node_config_versions SET sealed=1 WHERE node_id=c->>'node_id' AND revision=v_revision;
  UPDATE node_dns_expectations SET node_revision=v_revision,revision=revision+1 WHERE node_id=c->>'node_id' AND node_revision=v_revision-1 AND EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=c->>'node_id' AND operation_kind='create' AND state IN('waiting_address','pending'));
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=c->>'node_id');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,resource_revision) VALUES(c->>'audit_id',v_machine.owner_id,'agent.node_members_reconciled',c->>'node_id',v_now,v_revision);
 END LOOP;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=v_machine.id;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION agent_audience_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION agent_audience_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION agent_audience_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;
