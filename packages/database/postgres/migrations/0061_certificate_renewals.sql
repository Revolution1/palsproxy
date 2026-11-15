CREATE FUNCTION certificate_renewals_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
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
   AND (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1)=c.node_revision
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
  VALUES(p_input->>'id',c.owner_id,c.machine_id,c.node_id,c.node_revision,c.connection_id,c.connection_revision,c.server_name,c.environment,rp.creator_key_hash,'awaiting_csr',1,v_now,v_now+3600,v_now,rp.node_id,rp.revision);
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
   OR (SELECT max(revision) FROM node_config_versions WHERE node_id=c.node_id AND sealed=1) IS DISTINCT FROM c.node_revision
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
REVOKE ALL ON FUNCTION certificate_renewals_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_renewals_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_renewals_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_renewal_owner_suspended_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.status<>'active' THEN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp())) WHERE state='active' AND owner_id=NEW.id;END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_renewal_owner_suspended_v1() FROM PUBLIC;
CREATE TRIGGER certificate_renewal_owner_suspended AFTER UPDATE OF status ON members FOR EACH ROW EXECUTE FUNCTION certificate_renewal_owner_suspended_v1();

CREATE FUNCTION certificate_renewal_dns_changed_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.revision<>OLD.revision OR NEW.status<>OLD.status THEN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp())) WHERE state='active' AND base_request_id IN(SELECT id FROM certificate_tasks WHERE connection_id=NEW.id);END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_renewal_dns_changed_v1() FROM PUBLIC;
CREATE TRIGGER certificate_renewal_dns_changed AFTER UPDATE OF revision,status ON dns_connections FOR EACH ROW EXECUTE FUNCTION certificate_renewal_dns_changed_v1();

CREATE FUNCTION certificate_renewal_key_revoked_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.scopes IS DISTINCT FROM OLD.scopes OR NEW.resource_policy IS DISTINCT FROM OLD.resource_policy THEN UPDATE certificate_renewal_policies SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp())) WHERE state='active' AND creator_key_hash=NEW.token_hash;END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_renewal_key_revoked_v1() FROM PUBLIC;
CREATE TRIGGER certificate_renewal_key_revoked AFTER UPDATE OF revoked_at,scopes,resource_policy ON api_keys FOR EACH ROW EXECUTE FUNCTION certificate_renewal_key_revoked_v1();
