CREATE TABLE source_managed_nodes(source_id TEXT NOT NULL REFERENCES sources(id),node_id TEXT NOT NULL REFERENCES node_instances(id),PRIMARY KEY(source_id,node_id));
CREATE INDEX managed_node_sources ON source_managed_nodes(node_id,source_id);
CREATE FUNCTION managed_node_audience_v1(p_node TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT COALESCE(jsonb_agg(u.id ORDER BY u.id),'[]'::JSONB) FROM members u WHERE u.status='active' AND EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN members owner ON owner.id=s.owner_id JOIN node_instances n ON n.id=b.node_id JOIN machines m ON m.id=n.machine_id
 WHERE n.id=p_node AND n.archived_at IS NULL AND m.enrollment_state='paired' AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND owner.status='active' AND m.owner_id=s.owner_id
 AND (u.id=s.owner_id OR (NOT (COALESCE(s.sharing::JSONB->'excluded_member_ids','[]'::JSONB) ? u.id) AND (s.visibility='circle' OR (s.visibility='groups' AND EXISTS(SELECT 1 FROM source_group_grants sg JOIN member_groups g ON g.id=sg.group_id JOIN member_group_members gm ON gm.group_id=sg.group_id AND gm.member_id=sg.member_id WHERE sg.source_id=s.id AND sg.member_id=u.id AND g.status='active'))))))
$$;
REVOKE ALL ON source_managed_nodes FROM PUBLIC;
REVOKE ALL ON FUNCTION managed_node_audience_v1(TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON source_managed_nodes FROM %I',r);EXECUTE format('REVOKE ALL ON FUNCTION managed_node_audience_v1(TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON source_managed_nodes TO service_role;GRANT EXECUTE ON FUNCTION managed_node_audience_v1(TEXT) TO service_role;END IF;
END $roles$;
CREATE FUNCTION agent_audience_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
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
CREATE FUNCTION machine_presence_valid_v1(p_machine TEXT,p_report JSONB,p_presence JSONB,p_received TEXT) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT COALESCE(
 (p_presence->>'sampled_at')::TIMESTAMPTZ BETWEEN p_received::TIMESTAMPTZ-INTERVAL '90 seconds' AND p_received::TIMESTAMPTZ
 AND p_presence->>'boot_id'=p_report->>'boot_id' AND p_presence->>'sequence'=p_report->>'sequence' AND p_presence->>'applied_revision'=p_report->>'applied_revision' AND p_report->>'core_state'='running'
 AND EXISTS(SELECT 1 FROM machines WHERE id=p_machine AND desired_revision=(p_presence->>'applied_revision')::BIGINT)
 AND (SELECT count(*) FROM node_instances WHERE machine_id=p_machine AND archived_at IS NULL)=jsonb_array_length(p_presence->'nodes')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_presence->'nodes') j WHERE NOT EXISTS(
 SELECT 1 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=p_machine AND n.id=j->>'node_id' AND n.archived_at IS NULL AND v.sealed=1 AND v.revision=(j->>'revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND (SELECT count(*) FROM node_version_members WHERE node_id=n.id AND revision=v.revision)=jsonb_array_length(j->'members')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'members') u WHERE NOT EXISTS(SELECT 1 FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND g.member_id=u->>'member_id' AND member.status='active'))))
 AND NOT EXISTS(SELECT 1 FROM machine_presence_runtime WHERE machine_id=p_machine AND boot_id=p_presence->>'boot_id' AND (sequence>(p_presence->>'sequence')::BIGINT OR (sequence=(p_presence->>'sequence')::BIGINT AND payload<>p_presence)))
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_presence->'nodes') j WHERE j->'certificate' ? 'issued_request' AND NOT EXISTS(
 SELECT 1 FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id JOIN certificate_tasks t ON t.id=d.request_id JOIN certificate_issuance_operations i ON i.request_id=d.request_id
 WHERE s.node_id=j->>'node_id' AND d.machine_id=p_machine AND d.node_revision=(j->>'revision')::BIGINT AND d.request_id=j->'certificate'->'issued_request'->>'request_id' AND r.csr_sha256=j->'certificate'->'issued_request'->>'csr_sha256' AND r.fingerprint_sha256=j->'certificate'->>'fingerprint_sha256' AND t.server_name=j->'certificate'->>'server_name' AND j->'certificate'->>'reload_state'='loaded'
 AND (j->'certificate'->>'not_before')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_before')::TIMESTAMPTZ AND (j->'certificate'->>'not_after')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_after')::TIMESTAMPTZ)),FALSE)
$$;
REVOKE ALL ON FUNCTION machine_presence_valid_v1(TEXT,JSONB,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_presence_valid_v1(TEXT,JSONB,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_presence_valid_v1(TEXT,JSONB,JSONB,TEXT) TO service_role;END IF;
END $roles$;
CREATE FUNCTION agent_task_hints_v1(p_hash TEXT,p_machine TEXT) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT COALESCE((SELECT jsonb_build_object('data',jsonb_build_object(
 'certificate_requests',EXISTS(SELECT 1 FROM node_instances n JOIN certificate_tasks c ON c.node_id=n.id WHERE n.machine_id=i.machine_id AND c.machine_id=i.machine_id AND c.completed_at IS NULL AND c.state='awaiting_csr'),
 'issued_certificates',EXISTS(SELECT 1 FROM node_instances n JOIN certificate_tasks c ON c.node_id=n.id JOIN certificate_issuance_operations issuance ON issuance.request_id=c.id WHERE n.machine_id=i.machine_id AND c.machine_id=i.machine_id AND c.completed_at IS NULL AND c.state='csr_ready' AND issuance.state='issued' AND NOT EXISTS(SELECT 1 FROM certificate_receipts r WHERE r.request_id=c.id)))) FROM machine_identity_v1(p_hash) i WHERE i.machine_id=p_machine),jsonb_build_object('error','authentication_required'))
$$;
REVOKE ALL ON FUNCTION agent_task_hints_v1(TEXT,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION agent_task_hints_v1(TEXT,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION agent_task_hints_v1(TEXT,TEXT) TO service_role;END IF;
END $roles$;
