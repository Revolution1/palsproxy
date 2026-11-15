-- Current certificate authority, shared by Agent and workflow transitions.
CREATE FUNCTION certificate_resource_authorized_v1(c certificate_tasks) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.id=c.node_id AND n.machine_id=m.id JOIN dns_connections d ON d.id=c.connection_id JOIN members owner ON owner.id=c.owner_id WHERE m.id=c.machine_id AND owner.status='active' AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id
 AND (d.site_node_id IS NULL OR (d.site_node_id=c.node_id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.binding_id=d.id AND sd.name=c.server_name)))
 AND d.status='active' AND d.revision=c.connection_revision AND d.names::JSONB ? c.server_name
 AND (c.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=c.creator_key_hash AND k.member_id=c.owner_id AND k.revoked_at IS NULL AND k.expires_at>extract(epoch FROM clock_timestamp()) AND k.scopes::JSONB ?& ARRAY['machines:read','machines:write'] AND (d.site_node_id IS NOT NULL OR k.scopes::JSONB ? 'dns:write') AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id AND (d.site_node_id IS NOT NULL OR k.resource_policy::JSONB->'dns_connections'->'existing_ids' ? d.id))));
$fn$;
CREATE FUNCTION certificate_task_live_v1(c certificate_tasks) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT c.completed_at IS NULL AND certificate_resource_authorized_v1(c)
 AND EXISTS(SELECT 1 FROM machines m JOIN node_instances n ON n.id=c.node_id AND n.machine_id=m.id JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0 AND (d.site_node_id IS NULL OR EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.state='configured')))
 AND (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1)=c.node_revision AND c.expires_at>extract(epoch FROM clock_timestamp())
 AND (c.renewal_node_id IS NULL OR EXISTS(SELECT 1 FROM certificate_renewal_policies rp WHERE rp.node_id=c.renewal_node_id AND rp.owner_id=c.owner_id AND rp.state='active' AND rp.revision=c.renewal_revision AND rp.active_request_id=c.id))
 AND NOT EXISTS(SELECT 1 FROM certificate_workflows w WHERE w.request_id=c.id AND w.state IN('cancel_requested','cancelled'));
$fn$;
CREATE FUNCTION certificate_actor_access_v1(p JSONB,c certificate_tasks,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p->>'kind'='certificate_workflow' THEN
  RETURN c.owner_id=p->>'owner_id' AND c.id=p->>'request_id' AND EXISTS(SELECT 1 FROM certificate_workflows w WHERE w.request_id=c.id AND w.stage=p->>'stage' AND w.revision=(p->>'revision')::BIGINT AND w.lease_token=p->>'lease_token' AND w.lease_until>v_now AND c.state<>'cancelled' AND CASE WHEN COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN w.cleanup_until>v_now AND w.state='cancel_requested' AND w.stage='cleanup' AND c.completed_at IS NULL AND certificate_resource_authorized_v1(c) ELSE w.deadline>v_now AND w.state='active' AND certificate_task_live_v1(c) END);
 END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:read','machines',c.machine_id);
 IF NOT FOUND OR actor.id<>c.owner_id THEN RETURN FALSE;END IF;
 RETURN EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.id=c.connection_id WHERE m.id=c.machine_id AND m.owner_id=c.owner_id AND d.owner_id=c.owner_id AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND (NOT p_write OR k.scopes::JSONB ? 'machines:write') AND (d.site_node_id IS NOT NULL OR (k.scopes::JSONB ? CASE WHEN p_write THEN 'dns:write' ELSE 'dns:read' END AND k.resource_policy::JSONB->'dns_connections'->'existing_ids' ? d.id)))));
END $fn$;
CREATE FUNCTION certificate_task_public_v1(c certificate_tasks) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'connection_id',c.connection_id,'connection_revision',c.connection_revision,'server_name',c.server_name,'environment',c.environment,'state',c.state,'revision',c.revision,'csr_sha256',c.csr_sha256,'created_at',c.created_at,'expires_at',c.expires_at,'updated_at',c.updated_at,'authorization_current',certificate_task_live_v1(c) AND c.state<>'cancelled');
$fn$;
CREATE FUNCTION certificate_tasks_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';v_machine TEXT:=p_input->>'machine';v_node TEXT:=p_input->>'node';v_count INTEGER;result JSONB;v_intent JSONB:=p_input->'input';v_hash TEXT:=p_input->>'hash';
BEGIN
 IF p_action IN('certificate_agent_pending','certificate_agent_intent','certificate_agent_attach','certificate_agent_issued','certificate_agent_received') THEN
  SELECT a.machine_id INTO v_machine FROM machine_credentials a JOIN machines m ON m.id=a.machine_id JOIN members owner ON owner.id=m.owner_id WHERE a.token_hash=v_hash AND a.revoked_at IS NULL AND m.enrollment_state='paired' AND owner.status='active' AND (v_machine IS NULL OR a.machine_id=v_machine) FOR SHARE OF a,m,owner;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','authentication_required');END IF;
  IF p_action='certificate_agent_pending' THEN
   SELECT COALESCE(jsonb_agg(row ORDER BY row->>'request_id'),'[]'::JSONB) INTO result FROM(SELECT jsonb_build_object('request_id',t.id,'machine_id',t.machine_id,'node_id',t.node_id,'node_revision',t.node_revision,'server_name',t.server_name) AS row FROM certificate_tasks t WHERE t.machine_id=v_machine AND t.state='awaiting_csr' AND certificate_task_live_v1(t) ORDER BY t.id LIMIT 101)q;
   RETURN jsonb_build_object('data',jsonb_build_object('machine_id',v_machine,'items',result));
  ELSIF p_action='certificate_agent_issued' THEN
   SELECT COALESCE(jsonb_agg(row ORDER BY row->>'request_id'),'[]'::JSONB) INTO result FROM(SELECT jsonb_build_object('request_id',t.id,'machine_id',t.machine_id,'node_id',t.node_id,'node_revision',t.node_revision,'server_name',t.server_name,'csr_sha256',t.csr_sha256)||CASE WHEN v_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('receipt_json',i.receipt_json) END AS row FROM certificate_tasks t JOIN certificate_issuance_operations i ON i.request_id=t.id WHERE t.machine_id=v_machine AND t.state='csr_ready' AND i.state='issued' AND certificate_task_live_v1(t) AND (v_id IS NULL OR t.id=v_id) ORDER BY t.id LIMIT 101)q;
   RETURN jsonb_build_object('data',result);
  END IF;
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND certificate_task_live_v1(t) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='certificate_agent_intent' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  IF p_action='certificate_agent_intent' THEN
   IF c.state NOT IN('awaiting_csr','csr_ready') THEN RETURN jsonb_build_object('error','not_found');END IF;
   RETURN jsonb_build_object('data',jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'server_name',c.server_name));
  ELSIF p_action='certificate_agent_attach' THEN
   IF c.machine_id IS DISTINCT FROM v_intent->>'machine_id' OR c.node_id IS DISTINCT FROM v_intent->>'node_id' OR c.node_revision IS DISTINCT FROM (v_intent->>'node_revision')::BIGINT OR c.server_name IS DISTINCT FROM v_intent->>'server_name' OR NOT(c.state='awaiting_csr' OR (c.state='csr_ready' AND c.csr_sha256=p_input->'csr'->>'csr_sha256' AND c.csr_pem=p_input->'csr'->>'csr_pem')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_tasks SET csr_pem=p_input->'csr'->>'csr_pem',csr_sha256=p_input->'csr'->>'csr_sha256',revision=revision+CASE WHEN state='awaiting_csr' THEN 1 ELSE 0 END,updated_at=CASE WHEN state='awaiting_csr' THEN v_now ELSE updated_at END,state='csr_ready' WHERE id=c.id;
  ELSIF p_action='certificate_agent_received' THEN
   IF c.state<>'csr_ready' OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=c.id AND i.state='issued' AND i.receipt_json::JSONB->'certificate'->>'csr_sha256'=p_input->'input'->>'csr_sha256' AND i.receipt_json::JSONB->'certificate'->>'fingerprint_sha256'=p_input->'input'->>'fingerprint_sha256') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   INSERT INTO certificate_receipts(request_id,csr_sha256,fingerprint_sha256,received_at) VALUES(c.id,p_input->'input'->>'csr_sha256',p_input->'input'->>'fingerprint_sha256',v_now) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id;
  END IF;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='certificate_task_create' THEN
  IF p->>'kind' NOT IN('session','key') OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'machines:write','machines',v_intent->>'machine_id')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at)
  SELECT v_intent->>'request_id',p->>'id',m.id,n.id,(v_intent->>'node_revision')::BIGINT,d.id,d.revision,v_intent->>'server_name',COALESCE(v_intent->>'environment','staging'),CASE WHEN p->>'kind'='key' THEN p->>'hash' END,'awaiting_csr',1,v_now,v_now+3600,v_now
  FROM machines m JOIN node_instances n ON n.machine_id=m.id JOIN dns_connections d ON d.owner_id=m.owner_id
  WHERE m.id=v_intent->>'machine_id' AND n.id=v_intent->>'node_id' AND m.owner_id=p->>'id' AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0
  AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(v_intent->>'node_revision')::BIGINT
  AND (d.site_node_id IS NULL OR (d.site_node_id=n.id AND EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.node_id=n.id AND sd.binding_id=d.id AND sd.name=v_intent->>'server_name' AND sd.state='configured'))) AND d.id=v_intent->>'connection_id' AND d.revision=(v_intent->>'connection_revision')::BIGINT AND d.status='active' AND d.names::JSONB ? (v_intent->>'server_name')
  AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.scopes::JSONB ? 'machines:read' AND (d.site_node_id IS NOT NULL OR (k.scopes::JSONB ? 'dns:write' AND k.resource_policy::JSONB->'dns_connections'->'existing_ids' ? d.id))))
  ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE certificate_tasks.owner_id=excluded.owner_id AND certificate_tasks.machine_id=excluded.machine_id AND certificate_tasks.node_id=excluded.node_id AND certificate_tasks.node_revision=excluded.node_revision AND certificate_tasks.connection_id=excluded.connection_id AND certificate_tasks.connection_revision=excluded.connection_revision AND certificate_tasks.server_name=excluded.server_name AND certificate_tasks.environment=excluded.environment AND certificate_tasks.creator_key_hash IS NOT DISTINCT FROM excluded.creator_key_hash AND certificate_tasks.state<>'cancelled' AND certificate_tasks.expires_at>v_now;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT * INTO c FROM certificate_tasks WHERE id=v_intent->>'request_id';
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_requested',c.node_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',certificate_task_public_v1(c));
 ELSIF p_action='certificate_task_latest' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,FALSE) ORDER BY (t.state<>'cancelled') DESC,t.created_at DESC,t.id DESC LIMIT 1;
  RETURN jsonb_build_object('data',jsonb_build_object('task',CASE WHEN FOUND THEN certificate_task_public_v1(c) END));
 ELSIF p_action='certificate_task_read' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,COALESCE((p_input->>'write')::BOOLEAN,FALSE));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  RETURN jsonb_build_object('data',certificate_task_public_v1(c));
 ELSIF p_action='certificate_task_cancel' THEN
  SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND t.machine_id=v_machine AND t.node_id=v_node AND certificate_actor_access_v1(p,t,TRUE) FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF NOT ((c.revision=(p_input->>'revision')::BIGINT AND c.state IN('awaiting_csr','csr_ready')) OR (c.revision=(p_input->>'revision')::BIGINT+1 AND c.state='cancelled')) OR NOT(NOT EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=c.id AND o.state<>'prepared') OR EXISTS(SELECT 1 FROM certificate_orders o JOIN certificate_challenge_operations h ON h.request_id=o.request_id JOIN certificate_txt_operations x ON x.request_id=o.request_id WHERE o.request_id=c.id AND o.state='order_known' AND h.state='authorization_failed' AND h.failure_receipt_json IS NOT NULL AND x.state IN('cleaned','not_required') AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=o.request_id))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE certificate_tasks SET revision=revision+CASE WHEN state='cancelled' THEN 0 ELSE 1 END,updated_at=CASE WHEN state='cancelled' THEN updated_at ELSE v_now END,state='cancelled' WHERE id=c.id;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',c.owner_id,'node.certificate_cancelled',c.node_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id);
  RETURN jsonb_build_object('data',NULL);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $fn$;
DO $roles$ DECLARE signature TEXT;r TEXT;BEGIN
 FOREACH signature IN ARRAY ARRAY['certificate_resource_authorized_v1(certificate_tasks)','certificate_task_live_v1(certificate_tasks)','certificate_actor_access_v1(jsonb,certificate_tasks,boolean)','certificate_task_public_v1(certificate_tasks)','certificate_tasks_v1(text,jsonb,text)'] LOOP
 EXECUTE 'REVOKE ALL ON FUNCTION '||signature||' FROM PUBLIC';
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',signature,r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION '||signature||' TO service_role';END IF;
 END LOOP;
END $roles$;
CREATE FUNCTION site_certificate_dispatch_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));row RECORD;b JSONB:=p_input->'binding';cfg JSONB:=p_input->'config';
BEGIN
 IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 FOR row IN SELECT sd.binding_id,sd.creator_kind,sd.creator_key_hash,sd.name,m.id AS machine_id,m.owner_id,n.id AS node_id,d.revision AS connection_revision,(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1) AS node_revision
 FROM site_node_dns sd JOIN node_instances n ON n.id=sd.node_id JOIN node_connection_metadata cm ON cm.node_id=n.id JOIN machines m ON m.id=n.machine_id JOIN members u ON u.id=m.owner_id JOIN dns_connections d ON d.id=sd.binding_id AND d.site_node_id=n.id
 WHERE sd.instance_id=cfg->>'instance' AND sd.zone_id=cfg->>'zone_id' AND sd.zone_name=cfg->>'zone_name' AND sd.state='configured' AND cm.tls_required=1 AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired' AND u.status='active' AND d.owner_id=m.owner_id AND d.status='active'
 AND (sd.creator_key_hash IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.token_hash=sd.creator_key_hash AND k.member_id=m.owner_id AND k.revoked_at IS NULL AND k.expires_at>v_now AND k.scopes::JSONB ?& ARRAY['machines:read','machines:write'] AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id))
 AND NOT EXISTS(SELECT 1 FROM certificate_tasks WHERE node_id=n.id) ORDER BY sd.created_at,sd.node_id LIMIT (p_input->>'limit')::INTEGER FOR UPDATE OF sd,n,m,u,d
 LOOP
  INSERT INTO certificate_tasks(id,owner_id,machine_id,node_id,node_revision,connection_id,connection_revision,server_name,environment,creator_key_hash,state,revision,created_at,expires_at,updated_at) VALUES(row.binding_id,row.owner_id,row.machine_id,row.node_id,row.node_revision,row.binding_id,row.connection_revision,row.name,p_input->>'environment',row.creator_key_hash,'awaiting_csr',1,v_now,v_now+3600,v_now) ON CONFLICT(id) DO NOTHING;
  INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,deadline,next_run_at,created_at,updated_at) SELECT c.id,row.creator_kind,b->>'issuer_origin',b->>'issuer_id',b->>'account_url',b->>'account_key_sha256',1,c.expires_at,v_now,v_now,v_now FROM certificate_tasks c WHERE c.id=row.binding_id AND c.state='awaiting_csr' AND c.completed_at IS NULL ON CONFLICT(request_id) DO NOTHING;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION site_certificate_dispatch_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION site_certificate_dispatch_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION site_certificate_dispatch_v1(JSONB) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_renewal_task_pins_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.renewal_node_id IS DISTINCT FROM OLD.renewal_node_id OR NEW.renewal_revision IS DISTINCT FROM OLD.renewal_revision THEN
 RAISE EXCEPTION 'certificate renewal task pins are immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_renewal_task_pins_v1() FROM PUBLIC;
CREATE TRIGGER certificate_renewal_task_pins BEFORE UPDATE ON certificate_tasks FOR EACH ROW EXECUTE FUNCTION certificate_renewal_task_pins_v1();

CREATE FUNCTION certificate_task_completion_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF (OLD.completed_at IS NOT NULL AND NEW.completed_at IS DISTINCT FROM OLD.completed_at)
 OR (NEW.completed_at IS NOT NULL AND (NEW.state<>'csr_ready'
 OR NOT EXISTS(SELECT 1 FROM certificate_workflows w JOIN certificate_receipts r ON r.request_id=w.request_id JOIN certificate_issuance_operations i ON i.request_id=w.request_id WHERE w.request_id=NEW.id AND w.state='completed' AND i.state='issued')
 OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.id AND x.state NOT IN ('cleaned','not_required')))) THEN
 RAISE EXCEPTION 'certificate completion requires confirmed workflow result and DNS cleanup' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_task_completion_v1() FROM PUBLIC;
CREATE TRIGGER certificate_task_completion BEFORE UPDATE ON certificate_tasks FOR EACH ROW EXECUTE FUNCTION certificate_task_completion_v1();

CREATE FUNCTION certificate_task_pending_order_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state='cancelled' AND OLD.state<>'cancelled'
 AND EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=OLD.id AND o.state<>'prepared')
 AND NOT EXISTS(
  SELECT 1 FROM certificate_orders o JOIN certificate_challenge_operations h ON h.request_id=o.request_id
   JOIN certificate_txt_operations x ON x.request_id=o.request_id
  WHERE o.request_id=OLD.id AND o.state='order_known' AND h.state='authorization_failed'
   AND h.failure_receipt_json IS NOT NULL AND x.state IN ('cleaned','not_required')
   AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=o.request_id)
 )
 AND NOT EXISTS(
  SELECT 1 FROM certificate_workflows w WHERE w.request_id=OLD.id AND w.state='cancel_requested'
   AND w.stage='cleanup' AND w.cleanup_until>floor(extract(epoch FROM clock_timestamp())) AND w.lease_token IS NOT NULL AND w.lease_until>floor(extract(epoch FROM clock_timestamp()))
   AND NOT EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=w.request_id AND state='submitted')
   AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=w.request_id AND state NOT IN ('prepared','cleaned','not_required'))
   AND NOT EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=w.request_id AND state IN ('submitted','accepted'))
   AND NOT EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=w.request_id AND state='submitted')
   AND NOT EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=w.request_id)
 ) THEN
 RAISE EXCEPTION 'certificate order requires reconciliation' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_task_pending_order_v1() FROM PUBLIC;
CREATE TRIGGER certificate_task_pending_order BEFORE UPDATE ON certificate_tasks FOR EACH ROW EXECUTE FUNCTION certificate_task_pending_order_v1();

CREATE FUNCTION certificate_tasks_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.machine_id<>OLD.machine_id OR NEW.node_id<>OLD.node_id OR NEW.node_revision<>OLD.node_revision
 OR NEW.connection_id<>OLD.connection_id OR NEW.connection_revision<>OLD.connection_revision OR NEW.server_name<>OLD.server_name OR NEW.environment<>OLD.environment
 OR NEW.creator_key_hash IS DISTINCT FROM OLD.creator_key_hash OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
 OR (OLD.state='cancelled' AND NEW.state<>'cancelled') OR (OLD.state='csr_ready' AND NEW.state='awaiting_csr')
 OR (OLD.csr_sha256 IS NOT NULL AND (NEW.csr_sha256 IS DISTINCT FROM OLD.csr_sha256 OR NEW.csr_pem IS DISTINCT FROM OLD.csr_pem)) THEN
 RAISE EXCEPTION 'certificate task intent is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_tasks_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_tasks_immutable BEFORE UPDATE ON certificate_tasks FOR EACH ROW EXECUTE FUNCTION certificate_tasks_immutable_v1();

CREATE FUNCTION certificate_workflow_task_cancelled_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state='cancelled' THEN
 UPDATE certificate_workflows SET state='cancelled',lease_token=NULL,lease_until=NULL,revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp()))
 WHERE request_id=NEW.id AND state IN ('active','attention','cancel_requested');
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_workflow_task_cancelled_v1() FROM PUBLIC;
CREATE TRIGGER certificate_workflow_task_cancelled AFTER UPDATE ON certificate_tasks FOR EACH ROW EXECUTE FUNCTION certificate_workflow_task_cancelled_v1();
