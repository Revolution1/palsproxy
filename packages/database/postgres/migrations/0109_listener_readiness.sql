-- Record only why a listener was withheld, scoped to the exact machine
-- revision. Configuration, account secrets and certificate keys stay private.
ALTER TABLE node_connection_metadata ADD COLUMN deferred TEXT CHECK(deferred IN ('certificate','access'));
ALTER TABLE node_connection_metadata ADD COLUMN deferred_revision BIGINT
 CHECK((deferred_revision IS NULL) = (deferred IS NULL));

-- Fleet rejects a different wire configuration at an unchanged revision.
-- A stopped Agent may have applied the old snapshot with idle listeners.
-- A running Agent had to report every listener to acknowledge that snapshot.
UPDATE machines SET desired_revision=desired_revision+1 WHERE id IN (
 SELECT m.id FROM machine_runtime m JOIN node_instances n ON n.machine_id=m.id
 WHERE (m.heartbeat::jsonb->>'applied_revision')::bigint=m.desired_revision AND m.heartbeat::jsonb->>'core_state'='stopped'
 AND n.archived_at IS NULL AND n.paused=0 AND n.protocol NOT IN ('trojan','vless','vmess')
);

-- Publish deferrals under the same machine and audience locks as configuration.
CREATE OR REPLACE FUNCTION agent_audience_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_machine machines%ROWTYPE;c JSONB;v_expected JSONB;v_revision BIGINT;v_now TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 IF p_action='managed_audience' THEN RETURN jsonb_build_object('data',managed_node_audience_v1(p_input->>'node_id'));END IF;
 IF p_action NOT IN('agent_audience_assert','agent_audience_apply') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT m.* INTO v_machine FROM machines m JOIN machine_credentials credential ON credential.machine_id=m.id JOIN members owner ON owner.id=m.owner_id WHERE credential.token_hash=p_input->>'hash' AND credential.revoked_at IS NULL AND owner.status='active' AND m.enrollment_state='paired' AND m.id=p_input->>'machine_id' AND m.revision=(p_input->>'revision')::BIGINT FOR UPDATE OF m FOR SHARE OF credential,owner;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='agent_audience_assert' THEN
  IF (p_input->>'desired_revision')::bigint<>v_machine.desired_revision THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  FOR c IN SELECT value FROM jsonb_array_elements(p_input->'audiences') LOOP
   SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(c->'members');
   IF managed_node_audience_v1(c->>'node_id')<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  INSERT INTO node_connection_metadata(node_id,tls_required,deferred,deferred_revision)
  SELECT n.id,CASE WHEN (x->>'tls_required')::BOOLEAN THEN 1 ELSE 0 END,x->>'deferred',(x->>'deferred_revision')::BIGINT
  FROM jsonb_array_elements(p_input->'metadata') x JOIN node_instances n ON n.id=x->>'node_id'
  WHERE n.machine_id=v_machine.id AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(x->>'revision')::BIGINT
  ON CONFLICT(node_id) DO UPDATE SET deferred=excluded.deferred,deferred_revision=excluded.deferred_revision
  WHERE node_connection_metadata.deferred IS DISTINCT FROM excluded.deferred OR node_connection_metadata.deferred_revision IS DISTINCT FROM excluded.deferred_revision;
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
  UPDATE node_certificate_selections SET member_revision=v_revision WHERE node_id=c->>'node_id' AND COALESCE(member_revision,(SELECT node_revision FROM certificate_deployments WHERE request_id=node_certificate_selections.request_id))=v_revision-1;
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=c->>'node_id');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,resource_revision) VALUES(c->>'audit_id',v_machine.owner_id,'agent.node_members_reconciled',c->>'node_id',v_now,v_revision);
 END LOOP;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=v_machine.id;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

-- Count and validate the same set. A deferred node cannot replace a live one.
CREATE OR REPLACE FUNCTION machine_presence_valid_v1(p_machine TEXT,p_report JSONB,p_presence JSONB,p_received TEXT) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 WITH expected AS (
  SELECT n.id FROM node_instances n WHERE n.machine_id=p_machine AND n.archived_at IS NULL AND n.paused=0
  AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=(p_presence->>'applied_revision')::BIGINT)
 )
 SELECT COALESCE(
 (p_presence->>'sampled_at')::TIMESTAMPTZ BETWEEN p_received::TIMESTAMPTZ-INTERVAL '90 seconds' AND p_received::TIMESTAMPTZ
 AND p_presence->>'boot_id'=p_report->>'boot_id' AND p_presence->>'sequence'=p_report->>'sequence' AND p_presence->>'applied_revision'=p_report->>'applied_revision' AND p_report->>'core_state'='running'
 AND EXISTS(SELECT 1 FROM machines WHERE id=p_machine AND desired_revision=(p_presence->>'applied_revision')::BIGINT)
 AND (SELECT count(*) FROM expected)=jsonb_array_length(p_presence->'nodes')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_presence->'nodes') j WHERE NOT EXISTS(
 SELECT 1 FROM expected n JOIN node_config_versions v ON v.node_id=n.id WHERE n.id=j->>'node_id' AND v.sealed=1 AND v.revision=(j->>'revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND (SELECT count(*) FROM node_version_members WHERE node_id=n.id AND revision=v.revision)=jsonb_array_length(j->'members')
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'members') u WHERE NOT EXISTS(SELECT 1 FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND g.member_id=u->>'member_id' AND member.status='active'))))
 AND NOT EXISTS(SELECT 1 FROM machine_presence_runtime WHERE machine_id=p_machine AND boot_id=p_presence->>'boot_id' AND (sequence>(p_presence->>'sequence')::BIGINT OR (sequence=(p_presence->>'sequence')::BIGINT AND payload<>p_presence)))
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_presence->'nodes') j WHERE j->'certificate' ? 'issued_request' AND NOT EXISTS(
 SELECT 1 FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id JOIN certificate_tasks t ON t.id=d.request_id JOIN certificate_issuance_operations i ON i.request_id=d.request_id
 WHERE s.node_id=j->>'node_id' AND d.machine_id=p_machine AND COALESCE(s.member_revision,d.node_revision)=(j->>'revision')::BIGINT AND d.request_id=j->'certificate'->'issued_request'->>'request_id' AND r.csr_sha256=j->'certificate'->'issued_request'->>'csr_sha256' AND r.fingerprint_sha256=j->'certificate'->>'fingerprint_sha256' AND t.server_name=j->'certificate'->>'server_name' AND j->'certificate'->>'reload_state'='loaded'
 AND (j->'certificate'->>'not_before')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_before')::TIMESTAMPTZ AND (j->'certificate'->>'not_after')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_after')::TIMESTAMPTZ)),FALSE)
$$;

-- Catalog and follow may bind an idle listener. Delivery requires it to be live.
CREATE OR REPLACE FUNCTION managed_source_current_v1(p JSONB,g JSONB,p_now BIGINT,p_member_preview BOOLEAN) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=COALESCE(p_now,floor(extract(epoch FROM clock_timestamp())*1000));v_low TEXT;v_high TEXT;
BEGIN
 IF p_member_preview AND p->>'kind'='key' THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSE SELECT * INTO actor FROM managed_source_actor_v1(p);END IF;
 IF actor.id IS NULL THEN RETURN FALSE;END IF;
 IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=g->>'source_id' AND s.revision=(g->>'source_revision')::BIGINT AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' AND NOT p_member_preview THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id)) FOR SHARE) THEN RETURN FALSE;END IF;
 IF jsonb_typeof(g->'nodes') IS DISTINCT FROM 'array' OR jsonb_array_length(g->'nodes') NOT BETWEEN 1 AND 100 THEN RETURN FALSE;END IF;
 v_low:=to_char(to_timestamp((v_now-90000)::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_high:=to_char(to_timestamp(v_now::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'nodes') j WHERE NOT EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.revision=(j->>'node_revision')::BIGINT AND v.sealed=1
 WHERE b.source_id=g->>'source_id' AND n.id=j->>'node_id' AND n.machine_id=j->>'machine_id' AND m.owner_id=s.owner_id AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired'
 AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=m.desired_revision
  AND (cm.deferred='certificate' OR NOT p_member_preview OR p->>'kind'='subscription_generation'))
 AND m.revision=(j->>'machine_revision')::BIGINT AND m.desired_revision=(j->>'desired_revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id)
 AND m.last_received_at>=v_low AND m.last_received_at<=v_high AND (m.heartbeat::JSONB->>'core_state'='running'
  OR (p_member_preview AND p->>'kind'<>'subscription_generation' AND m.heartbeat::JSONB->>'core_state'='stopped'
  AND NOT EXISTS(SELECT 1 FROM authorized_subscription_access a WHERE a.node_id=n.id))) AND (m.heartbeat::JSONB->>'applied_revision')::BIGINT=m.desired_revision));
END $fn$;

CREATE OR REPLACE FUNCTION managed_source_v1(p_action TEXT,x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';actor members%ROWTYPE;s sources%ROWTYPE;result JSONB;
 member_preview BOOLEAN:=p_action='managed_source_snapshot' AND p->>'kind'='key' AND COALESCE((x->>'member_catalog')::BOOLEAN,FALSE);
BEGIN
 IF p_action='managed_source_assert' THEN
  IF NOT managed_source_current_v1(p,x->'expected',(x->>'now')::BIGINT) THEN RETURN jsonb_build_object('error','managed_source_changed');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF member_preview THEN SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSE SELECT * INTO actor FROM managed_source_actor_v1(p);END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO s FROM sources src WHERE src.id=x->>'id' AND src.kind='managed' AND src.status='active' AND NOT src.distribution_paused AND src.deleted_at IS NULL AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' AND NOT member_preview THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=src.id)) FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO result FROM(
 SELECT n.id AS node_id,n.name,n.machine_id,m.revision AS machine_revision,m.desired_revision,m.heartbeat::JSONB->>'observed_region' AS observed_region,v.revision,v.config_ciphertext,(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids
 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE b.source_id=s.id AND m.owner_id=s.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
 AND NOT EXISTS(SELECT 1 FROM node_connection_metadata cm WHERE cm.node_id=n.id AND cm.deferred_revision=m.desired_revision AND cm.deferred='certificate')
 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id) ORDER BY n.id LIMIT 101)row;
 IF jsonb_array_length(result)>100 THEN RETURN jsonb_build_object('error','node_configuration_unavailable');END IF;
 RETURN jsonb_build_object('data',jsonb_build_object('source',jsonb_build_object('id',s.id,'revision',s.revision),'nodes',result));
END $fn$;
