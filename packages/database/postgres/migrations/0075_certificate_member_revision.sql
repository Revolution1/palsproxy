-- Carry a certificate selection across member-only publications, never arbitrary settings edits.
ALTER TABLE node_certificate_selections ADD COLUMN member_revision BIGINT CHECK(member_revision>0);

CREATE OR REPLACE FUNCTION agent_configuration_snapshot_v1(p_hash TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE v_machine machines%ROWTYPE;v_nodes JSONB;
BEGIN
 SELECT m.* INTO v_machine FROM machines m JOIN machine_identity_v1(p_hash) i ON i.machine_id=m.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO v_nodes FROM (
 SELECT v.node_id,v.revision,v.config_ciphertext,n.sharing_managed,
 (SELECT jsonb_build_object('request_id',r.request_id,'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256)::TEXT FROM node_certificate_selections s JOIN certificate_deployments d ON d.request_id=s.request_id JOIN certificate_receipts r ON r.request_id=d.request_id WHERE s.node_id=n.id AND d.machine_id=n.machine_id AND COALESCE(s.member_revision,d.node_revision)=v.revision) AS issued_certificate,
 (SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=v.node_id AND revision=v.revision) AS member_ids,
 (SELECT count(*) FROM node_version_members g JOIN members m ON m.id=g.member_id WHERE g.node_id=v.node_id AND g.revision=v.revision AND m.status<>'active') AS inactive_members
 FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id WHERE n.machine_id=v_machine.id AND n.archived_at IS NULL AND n.paused=0 AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) ORDER BY n.id LIMIT 101
 )row;
 RETURN jsonb_build_object('data',jsonb_build_object('id',v_machine.id,'revision',v_machine.revision,'desired_revision',v_machine.desired_revision,'nodes',v_nodes));
END $fn$;

CREATE OR REPLACE FUNCTION machine_presence_valid_v1(p_machine TEXT,p_report JSONB,p_presence JSONB,p_received TEXT) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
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
 WHERE s.node_id=j->>'node_id' AND d.machine_id=p_machine AND COALESCE(s.member_revision,d.node_revision)=(j->>'revision')::BIGINT AND d.request_id=j->'certificate'->'issued_request'->>'request_id' AND r.csr_sha256=j->'certificate'->'issued_request'->>'csr_sha256' AND r.fingerprint_sha256=j->'certificate'->>'fingerprint_sha256' AND t.server_name=j->'certificate'->>'server_name' AND j->'certificate'->>'reload_state'='loaded'
 AND (j->'certificate'->>'not_before')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_before')::TIMESTAMPTZ AND (j->'certificate'->>'not_after')::TIMESTAMPTZ=(i.receipt_json::JSONB->'certificate'->>'not_after')::TIMESTAMPTZ)),FALSE)
$$;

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
  UPDATE node_certificate_selections SET member_revision=v_revision WHERE node_id=c->>'node_id' AND COALESCE(member_revision,(SELECT node_revision FROM certificate_deployments WHERE request_id=node_certificate_selections.request_id))=v_revision-1;
  UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=c->>'node_id');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,resource_revision) VALUES(c->>'audit_id',v_machine.owner_id,'agent.node_members_reconciled',c->>'node_id',v_now,v_revision);
 END LOOP;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=v_machine.id;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_deployment_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;result JSONB;v_write BOOLEAN:=COALESCE((p_input->>'write')::BOOLEAN,FALSE) OR p_action='certificate_deployment_select';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action='certificate_machine_observations' THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT jsonb_build_object('runtime',jsonb_build_object('enrollment_state',m.enrollment_state,'desired_revision',m.desired_revision,'last_received_at',m.last_received_at,'heartbeat',m.heartbeat::TEXT,'payload',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id)),
    'nodes',(SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) FROM (SELECT n.id AS node_id,n.name AS node_name,max(v.revision) AS revision FROM node_instances n JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 WHERE n.machine_id=m.id AND n.archived_at IS NULL GROUP BY n.id ORDER BY n.id LIMIT 100)row))
    INTO result FROM machine_runtime m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=p_input->>'request' AND t.machine_id=p_input->>'machine' AND t.node_id=p_input->>'node' AND certificate_actor_access_v1(p,t,v_write) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='certificate_deployment_select' THEN
  IF COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) OR c.state<>'csr_ready' OR NOT certificate_task_live_v1(c) OR NOT EXISTS(SELECT 1 FROM certificate_receipts WHERE request_id=c.id) OR EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=c.id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=c.machine_id AND revision=(p_input->>'revision')::BIGINT AND revision<9007199254740991 AND desired_revision<9007199254740991;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_deployments(request_id,machine_id,node_id,node_revision,desired_revision,created_at) SELECT c.id,c.machine_id,c.node_id,c.node_revision,m.desired_revision,v_now FROM machines m WHERE m.id=c.machine_id;
  INSERT INTO node_certificate_selections(node_id,request_id) VALUES(c.node_id,c.id) ON CONFLICT(node_id) DO UPDATE SET request_id=excluded.request_id,member_revision=NULL;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_selected',CASE WHEN p->>'kind'='certificate_workflow' THEN c.id ELSE c.node_id END,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN c.id END);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action<>'certificate_deployment_facts' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'received_at',r.received_at,'desired_revision',e.desired_revision,'created_at',e.created_at,'task_state',c.state,'authorization_current',certificate_task_live_v1(c) AND c.state<>'cancelled',
 'order_state',(SELECT state FROM certificate_orders WHERE request_id=c.id),'txt_state',(SELECT state FROM certificate_txt_operations WHERE request_id=c.id),'challenge_state',(SELECT state FROM certificate_challenge_operations WHERE request_id=c.id),'issuance_state',(SELECT state FROM certificate_issuance_operations WHERE request_id=c.id),'csr_sha256',r.csr_sha256,'fingerprint_sha256',r.fingerprint_sha256,
 'enrollment_state',m.enrollment_state,'heartbeat',m.heartbeat::TEXT,'last_received_at',m.last_received_at,'current_desired_revision',m.desired_revision,'presence',(SELECT payload::TEXT FROM machine_presence_runtime WHERE machine_id=m.id),'selected',COALESCE(s.request_id=c.id,FALSE),'effective_node_revision',CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END,'configuration_current',n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=CASE WHEN s.request_id=c.id THEN COALESCE(s.member_revision,c.node_revision) ELSE c.node_revision END)
 INTO result FROM machines base JOIN machine_runtime m ON m.id=base.id JOIN node_instances n ON n.id=c.node_id LEFT JOIN certificate_receipts r ON r.request_id=c.id LEFT JOIN certificate_deployments e ON e.request_id=c.id LEFT JOIN node_certificate_selections s ON s.node_id=c.node_id WHERE base.id=c.machine_id;
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION certificate_renewals_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';i JSONB:=p_input->'input';b JSONB:=p_input->'binding';c certificate_tasks%ROWTYPE;authority certificate_tasks%ROWTYPE;rp certificate_renewal_policies%ROWTYPE;w certificate_workflows%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_node TEXT:=p_input->>'node';v_next BIGINT;v_receipt JSONB;v_valid BOOLEAN;result JSONB;
BEGIN
 IF p_action='certificate_renewal_due' THEN
  IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.next_run_at,row.node_id),'[]'::JSONB) INTO result FROM (SELECT node_id,revision,next_run_at FROM certificate_renewal_policies WHERE state='active' AND next_run_at<=v_now ORDER BY next_run_at,node_id LIMIT (p_input->>'limit')::INTEGER)row;
  RETURN jsonb_build_object('data',result);
 END IF;
 SELECT * INTO rp FROM certificate_renewal_policies WHERE node_id=v_node FOR UPDATE;
 IF p_action='certificate_renewal_dispatch' THEN
  IF rp.node_id IS NULL OR rp.revision<>(p_input->>'revision')::BIGINT OR rp.state<>'active' THEN RETURN jsonb_build_object('data',NULL);END IF;
  SELECT * INTO c FROM certificate_tasks WHERE id=rp.base_request_id;
  SELECT * INTO w FROM certificate_workflows WHERE request_id=c.id;
  authority:=c;authority.creator_key_hash:=rp.creator_key_hash;
  v_valid:=certificate_resource_authorized_v1(authority) AND EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.machine_id=m.id WHERE m.id=c.machine_id AND m.enrollment_state='paired' AND n.id=c.node_id AND n.archived_at IS NULL AND n.paused=0)
   AND (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1)=(SELECT COALESCE(selection.member_revision,deployment.node_revision) FROM node_certificate_selections selection JOIN certificate_deployments deployment ON deployment.request_id=selection.request_id WHERE selection.node_id=c.node_id)
   AND EXISTS(SELECT 1 FROM node_certificate_selections WHERE node_id=c.node_id AND (request_id=c.id OR request_id=rp.active_request_id))
   AND w.issuer_origin=b->>'issuer_origin' AND w.issuer_id=b->>'issuer_id' AND w.account_url=b->>'account_url' AND w.account_key_sha256=b->>'account_key_sha256';
  IF NOT COALESCE(v_valid,FALSE) THEN
   UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=v_now WHERE node_id=v_node;
   RETURN jsonb_build_object('data',NULL);
  END IF;
  IF rp.active_request_id IS NOT NULL THEN
   SELECT * INTO c FROM certificate_tasks WHERE id=rp.active_request_id;
   SELECT * INTO w FROM certificate_workflows WHERE request_id=c.id;
   IF w.state='completed' AND c.completed_at IS NOT NULL THEN
    SELECT receipt_json::JSONB->'certificate' INTO v_receipt FROM certificate_issuance_operations WHERE request_id=c.id;
    v_next:=floor(extract(epoch FROM (v_receipt->>'not_before')::TIMESTAMPTZ)+(extract(epoch FROM (v_receipt->>'not_after')::TIMESTAMPTZ)-extract(epoch FROM (v_receipt->>'not_before')::TIMESTAMPTZ))*2/3);
    UPDATE certificate_renewal_policies SET base_request_id=c.id,active_request_id=NULL,next_run_at=v_next,last_error=NULL,updated_at=v_now WHERE node_id=v_node;
   ELSIF w.state='attention' THEN
    UPDATE certificate_renewal_policies SET last_error='renewal_failed',next_run_at=v_now+300,updated_at=v_now WHERE node_id=v_node;
   ELSIF w.state IN('failed','cancelled','cancel_requested') THEN
    UPDATE certificate_renewal_policies SET state='attention',last_error='renewal_failed',revision=revision+1,updated_at=v_now WHERE node_id=v_node;
   ELSE UPDATE certificate_renewal_policies SET next_run_at=v_now+60,last_error=NULL WHERE node_id=v_node;
   END IF;
   RETURN jsonb_build_object('data',NULL);
  END IF;
  IF rp.next_run_at>v_now OR EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=c.node_id AND state<>'cancelled' AND completed_at IS NULL) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at,renewal_node_id,renewal_revision)
  VALUES(p_input->>'id',c.owner_id,c.machine_id,c.node_id,(SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1),c.connection_id,c.connection_revision,c.server_name,c.environment,rp.creator_key_hash,'awaiting_csr',1,v_now,v_now+3600,v_now,rp.node_id,rp.revision);
  INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,deadline,next_run_at,created_at,updated_at)
  VALUES(p_input->>'id',rp.submitter_kind,w.issuer_origin,w.issuer_id,w.account_url,w.account_key_sha256,1,v_now+3600,v_now,v_now,v_now);
  UPDATE certificate_renewal_policies SET active_request_id=p_input->>'id',next_run_at=v_now+60,updated_at=v_now WHERE node_id=v_node;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(p_input->>'audit_id',rp.owner_id,'node.certificate_renewal_started',p_input->>'id',to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_input->>'id');
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p_action='certificate_renewal_read' THEN
  SELECT * INTO c FROM certificate_tasks WHERE id=rp.base_request_id;
  IF c.machine_id=p_input->>'machine' AND EXISTS(SELECT 1 FROM certificate_workflows WHERE request_id=c.id) AND certificate_actor_access_v1(p,c,COALESCE((p_input->>'write')::BOOLEAN,FALSE)) THEN
   result:=jsonb_build_object('node_id',rp.node_id,'state',rp.state,'revision',rp.revision,'base_request_id',rp.base_request_id,'next_run_at',rp.next_run_at,'active_request_id',rp.active_request_id,'last_error',rp.last_error,'updated_at',rp.updated_at);
  ELSE
   IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('policy',result));
 END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=i->>'request_id' AND t.machine_id=p_input->>'machine' AND t.node_id=v_node AND certificate_actor_access_v1(p,t,TRUE) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='certificate_renewal_certificate' THEN
  SELECT receipt_json::JSONB->'certificate' INTO v_receipt FROM certificate_issuance_operations WHERE request_id=c.id AND state='issued';
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('start',v_receipt->>'not_before','end',v_receipt->>'not_after'));
 ELSIF p_action<>'certificate_renewal_configure' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF NOT (i->>'enabled')::BOOLEAN THEN
  SELECT * INTO authority FROM certificate_tasks WHERE id=rp.base_request_id;
  IF rp.owner_id IS DISTINCT FROM p->>'id' OR rp.revision IS DISTINCT FROM (i->>'revision')::BIGINT OR authority.machine_id IS DISTINCT FROM p_input->>'machine' OR NOT certificate_actor_access_v1(p,authority,TRUE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE certificate_renewal_policies SET state='disabled',revision=revision+1,last_error=NULL,updated_at=v_now WHERE node_id=v_node;
 ELSE
  SELECT * INTO w FROM certificate_workflows WHERE request_id=c.id;
  IF c.completed_at IS NULL OR w.state IS DISTINCT FROM 'completed' OR w.deploy IS DISTINCT FROM 1 OR w.issuer_origin IS DISTINCT FROM b->>'issuer_origin' OR w.issuer_id IS DISTINCT FROM b->>'issuer_id' OR w.account_url IS DISTINCT FROM b->>'account_url' OR w.account_key_sha256 IS DISTINCT FROM b->>'account_key_sha256'
   OR NOT EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.machine_id=m.id JOIN members owner ON owner.id=m.owner_id JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND m.enrollment_state='paired' AND owner.status='active' AND n.id=c.node_id AND n.archived_at IS NULL AND n.paused=0 AND d.status='active' AND d.revision=c.connection_revision AND d.names::JSONB ? c.server_name)
   OR (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1) IS DISTINCT FROM (SELECT COALESCE(selection.member_revision,deployment.node_revision) FROM node_certificate_selections selection JOIN certificate_deployments deployment ON deployment.request_id=selection.request_id WHERE selection.node_id=c.node_id)
   OR NOT EXISTS(SELECT 1 FROM node_certificate_selections WHERE node_id=c.node_id AND request_id=c.id)
   OR EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=c.node_id AND state<>'cancelled' AND completed_at IS NULL)
   OR NOT COALESCE((((i->>'revision')::BIGINT=0 AND rp.node_id IS NULL) OR rp.revision=(i->>'revision')::BIGINT),FALSE)
   OR (p_input->>'next') IS NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_renewal_policies(node_id,owner_id,base_request_id,creator_key_hash,submitter_kind,state,revision,next_run_at,created_at,updated_at)
  VALUES(c.node_id,c.owner_id,c.id,CASE WHEN p->>'kind'='key' THEN p->>'hash' END,p->>'kind','active',1,(p_input->>'next')::BIGINT,v_now,v_now)
  ON CONFLICT(node_id) DO UPDATE SET base_request_id=excluded.base_request_id,creator_key_hash=excluded.creator_key_hash,submitter_kind=excluded.submitter_kind,state='active',revision=certificate_renewal_policies.revision+1,next_run_at=excluded.next_run_at,active_request_id=NULL,last_error=NULL,updated_at=v_now;
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',p->>'id',CASE WHEN (i->>'enabled')::BOOLEAN THEN 'node.certificate_renewal_enabled' ELSE 'node.certificate_renewal_disabled' END,v_node,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p->>'request_id');
 RETURN jsonb_build_object('data',NULL);
END $fn$;
