ALTER TABLE certificate_workflows ADD COLUMN renewal_policy_revision BIGINT CHECK(renewal_policy_revision >= 0);

CREATE OR REPLACE FUNCTION certificate_workflows_v1(p_action TEXT,x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';b JSONB:=x->'binding';i JSONB:=x->'input';e JSONB:=x->'evidence';v_id TEXT:=x->>'id';c certificate_tasks%ROWTYPE;w certificate_workflows%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));result JSONB;v_match BOOLEAN;v_live BOOLEAN;v_cleanup BOOLEAN;v_fact BOOLEAN;v_audit TEXT;
BEGIN
 IF p_action IN('certificate_workflow_due','certificate_workflow_due_cleanup') THEN
  IF (x->>'limit') IS NULL OR (x->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT COALESCE(jsonb_agg(request_id ORDER BY next_run_at,request_id),'[]'::JSONB) INTO result FROM (SELECT request_id,next_run_at FROM certificate_workflows WHERE next_run_at<=v_now AND (lease_until IS NULL OR lease_until<=v_now) AND CASE WHEN p_action='certificate_workflow_due' THEN state='active' ELSE state='cancel_requested' AND last_error IS NULL END ORDER BY next_run_at,request_id LIMIT (x->>'limit')::INTEGER) q;
  RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action='certificate_workflow_start' THEN
  result:=certificate_tasks_v1('certificate_task_create',x,p->>'request_id');
  IF result ? 'error' THEN RETURN result;END IF;
  SELECT * INTO c FROM certificate_tasks WHERE id=i->>'request_id' FOR UPDATE;
  INSERT INTO certificate_workflows(request_id,submitter_kind,issuer_origin,issuer_id,account_url,account_key_sha256,deploy,renewal_policy_revision,deadline,next_run_at,created_at,updated_at)
  VALUES(c.id,p->>'kind',b->>'issuer_origin',b->>'issuer_id',b->>'account_url',b->>'account_key_sha256',CASE WHEN (x->>'deploy')::BOOLEAN THEN 1 ELSE 0 END,CASE WHEN (x->>'deploy')::BOOLEAN AND (x->>'renew_after_install')::BOOLEAN THEN COALESCE((SELECT revision FROM certificate_renewal_policies WHERE node_id=c.node_id),0) END,c.expires_at,v_now,v_now,v_now)
  ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_workflows.submitter_kind=excluded.submitter_kind AND certificate_workflows.issuer_origin=excluded.issuer_origin AND certificate_workflows.issuer_id=excluded.issuer_id AND certificate_workflows.account_url=excluded.account_url AND certificate_workflows.account_key_sha256=excluded.account_key_sha256 AND certificate_workflows.deploy=excluded.deploy AND (certificate_workflows.renewal_policy_revision IS NULL)=(excluded.renewal_policy_revision IS NULL) AND certificate_workflows.state='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'workflow conflict' USING ERRCODE='23514';END IF;
  RETURN result;
 END IF;
 SELECT * INTO w FROM certificate_workflows WHERE request_id=v_id FOR UPDATE;
 SELECT * INTO c FROM certificate_tasks WHERE id=v_id;
 v_match:=COALESCE(w.issuer_origin=b->>'issuer_origin' AND w.issuer_id=b->>'issuer_id' AND w.account_url=b->>'account_url' AND w.account_key_sha256=b->>'account_key_sha256',FALSE);
 v_live:=COALESCE(c.state<>'cancelled' AND certificate_task_live_v1(c),FALSE);
 v_cleanup:=COALESCE(c.state<>'cancelled' AND c.completed_at IS NULL AND certificate_resource_authorized_v1(c),FALSE);
 IF p_action IN('certificate_workflow_claim','certificate_workflow_claim_cleanup','certificate_workflow_block') THEN
  IF p_action='certificate_workflow_claim' AND w.state='active' AND w.next_run_at<=v_now AND w.deadline>v_now AND (w.lease_until IS NULL OR w.lease_until<=v_now) AND w.attempts<12 AND v_match AND v_live
   OR p_action='certificate_workflow_claim_cleanup' AND w.state='cancel_requested' AND w.stage='cleanup' AND w.cleanup_until>v_now AND w.next_run_at<=v_now AND (w.lease_until IS NULL OR w.lease_until<=v_now) AND w.attempts<12 AND v_match AND v_cleanup THEN
   UPDATE certificate_workflows SET lease_token=x->>'token',lease_until=v_now+60,revision=revision+1,attempts=attempts+1,updated_at=v_now WHERE request_id=v_id RETURNING * INTO w;
   result:=jsonb_build_object('kind','certificate_workflow','request_id',v_id,'stage',w.stage,'revision',w.revision,'owner_id',c.owner_id,'lease_token',w.lease_token);
   IF p_action='certificate_workflow_claim_cleanup' THEN result:=result||jsonb_build_object('cleanup_only',TRUE);END IF;
   RETURN jsonb_build_object('data',result);
  END IF;
  IF p_action='certificate_workflow_block' AND w.state='active' AND (w.lease_until IS NULL OR w.lease_until<=v_now) AND (w.attempts>=12 OR w.deadline<=v_now OR NOT v_live OR NOT v_match) THEN
   UPDATE certificate_workflows SET state='attention',last_error=CASE WHEN attempts>=12 THEN 'stage_budget_exhausted' WHEN deadline<=v_now OR NOT v_live THEN 'authorization_changed' ELSE 'execution_unavailable' END,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=v_now WHERE request_id=v_id;
  ELSIF p_action='certificate_workflow_claim_cleanup' AND w.state='cancel_requested' AND w.last_error IS NULL AND (w.lease_until IS NULL OR w.lease_until<=v_now) AND (w.attempts>=12 OR w.cleanup_until<=v_now OR NOT v_cleanup OR NOT v_match) THEN
   UPDATE certificate_workflows SET last_error=CASE WHEN attempts>=12 THEN 'stage_budget_exhausted' WHEN cleanup_until<=v_now OR NOT v_cleanup THEN 'authorization_changed' ELSE 'execution_unavailable' END,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=v_now WHERE request_id=v_id;
  END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p_action IN('certificate_workflow_status','certificate_workflow_resume','certificate_workflow_cancel','certificate_workflow_resume_cleanup') THEN
  IF c.id IS NULL OR c.machine_id IS DISTINCT FROM x->>'machine' OR c.node_id IS DISTINCT FROM x->>'node' OR NOT certificate_actor_access_v1(p,c,p_action<>'certificate_workflow_status' OR COALESCE((x->>'write')::BOOLEAN,FALSE)) THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='certificate_workflow_status' THEN
   IF w.request_id IS NOT NULL THEN result:=jsonb_build_object('request_id',w.request_id,'state',w.state,'stage',w.stage,'revision',w.revision,'deploy',w.deploy=1,'deadline',w.deadline,'next_run_at',w.next_run_at,'attempts',w.attempts,'last_error',w.last_error,'created_at',w.created_at,'updated_at',w.updated_at);END IF;
   RETURN jsonb_build_object('data',jsonb_build_object('workflow',result));
  END IF;
  IF w.request_id IS NULL OR w.revision IS DISTINCT FROM (x->>'revision')::BIGINT THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='certificate_workflow_resume' THEN
   IF w.state<>'attention' OR w.deadline<=v_now OR NOT v_match OR NOT v_live THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_workflows SET state='active',attempts=0,last_error=NULL,next_run_at=v_now,lease_token=NULL,lease_until=NULL,revision=revision+1,updated_at=v_now WHERE request_id=v_id;
   v_audit:='node.certificate_workflow_resumed';
  ELSIF p_action='certificate_workflow_cancel' THEN
   IF w.state NOT IN('active','attention') OR c.completed_at IS NOT NULL OR c.state='cancelled' OR EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=v_id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_workflows SET state='cancel_requested',stage='cleanup',cancel_requested_at=COALESCE(cancel_requested_at,v_now),cleanup_until=COALESCE(cleanup_until,v_now+86400),revision=revision+1,attempts=0,last_error=NULL,lease_token=NULL,lease_until=NULL,next_run_at=v_now,updated_at=v_now WHERE request_id=v_id;
   v_audit:='node.certificate_cancellation_requested';
  ELSE
   IF w.state<>'cancel_requested' OR w.last_error IS NULL OR w.cleanup_until<=v_now OR w.lease_token IS NOT NULL OR NOT v_match OR NOT v_cleanup THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_workflows SET attempts=0,last_error=NULL,next_run_at=v_now,revision=revision+1,updated_at=v_now WHERE request_id=v_id;
   v_audit:='node.certificate_cleanup_resumed';
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(x->>'audit_id',c.owner_id,v_audit,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p->>'request_id');
  RETURN jsonb_build_object('data',NULL);
 END IF;
 -- Outcome recording only uses the original lease, even if resource authority expired.
 IF p_action IN('certificate_workflow_attention','certificate_workflow_stop_cleanup') THEN
  IF p->>'kind' IS DISTINCT FROM 'certificate_workflow' OR p->>'request_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF w.revision=(p->>'revision')::BIGINT AND w.lease_token=p->>'lease_token' THEN
   IF p_action='certificate_workflow_attention' THEN
    IF x->>'code' NOT IN('authorization_changed','stage_budget_exhausted','authorization_failed','execution_unavailable') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
    UPDATE certificate_workflows SET state='attention',last_error=x->>'code',revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=v_now WHERE request_id=v_id AND stage=p->>'stage' AND lease_until>v_now AND state='active';
   ELSE UPDATE certificate_workflows SET last_error='execution_unavailable',revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=v_now WHERE request_id=v_id AND state='cancel_requested';
   END IF;
  END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p->>'kind' IS DISTINCT FROM 'certificate_workflow' OR p->>'request_id' IS DISTINCT FROM v_id OR c.id IS NULL OR NOT certificate_actor_access_v1(p,c,TRUE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='certificate_workflow_inspect' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('machine_id',c.machine_id,'node_id',c.node_id,'task_state',c.state,'deploy',w.deploy,'machine_revision',(SELECT revision FROM machines WHERE id=c.machine_id),'txt_state',(SELECT state FROM certificate_txt_operations WHERE request_id=v_id),'challenge_state',(SELECT state FROM certificate_challenge_operations WHERE request_id=v_id)));
 ELSIF p_action='certificate_workflow_cleanup_facts' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('machine_id',c.machine_id,'node_id',c.node_id,'order_state',(SELECT state FROM certificate_orders WHERE request_id=v_id),'txt_state',(SELECT state FROM certificate_txt_operations WHERE request_id=v_id),'challenge_state',(SELECT state FROM certificate_challenge_operations WHERE request_id=v_id),'issuance_state',(SELECT state FROM certificate_issuance_operations WHERE request_id=v_id)));
 ELSIF p_action='certificate_workflow_release' THEN
  IF (x->>'delay') IS NULL OR (x->>'delay')::INTEGER NOT BETWEEN 1 AND 300 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE certificate_workflows SET lease_token=NULL,lease_until=NULL,next_run_at=v_now+(x->>'delay')::INTEGER,updated_at=v_now,revision=revision+1 WHERE request_id=v_id;
 ELSIF p_action='certificate_workflow_finish_cleanup' THEN
  IF NOT COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=v_id AND state='submitted') OR EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=v_id AND state NOT IN('prepared','cleaned','not_required')) OR EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=v_id AND state IN('submitted','accepted')) OR EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=v_id AND state='submitted') OR EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=v_id) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  UPDATE certificate_tasks SET state='cancelled',revision=revision+1,updated_at=v_now WHERE id=v_id;
  v_audit:='node.certificate_cancelled';
 ELSIF p_action IN('certificate_workflow_advance','certificate_workflow_complete') THEN
  IF COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='certificate_workflow_advance' THEN
   CASE w.stage||':'||(x->>'next')
    WHEN 'preparing:order' THEN v_fact:=c.state='csr_ready';
    WHEN 'order:dns' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_orders WHERE request_id=v_id AND state='order_known');
    WHEN 'dns:challenge' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=v_id AND state IN('present','not_required')) OR EXISTS(SELECT 1 FROM certificate_dns_preparations WHERE request_id=v_id AND receipt_json::JSONB->'proof'->>'authorization_state'='valid');
    WHEN 'challenge:cleanup' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=v_id AND state IN('authorization_valid','authorization_failed'));
    WHEN 'cleanup:issuance' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_challenge_operations WHERE request_id=v_id AND state='authorization_valid') AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=v_id AND state NOT IN('cleaned','not_required'));
    WHEN 'issuance:delivery' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=v_id AND state='issued' AND receipt_json IS NOT NULL);
    WHEN 'delivery:loading' THEN v_fact:=EXISTS(SELECT 1 FROM certificate_deployments WHERE request_id=v_id) AND EXISTS(SELECT 1 FROM node_certificate_selections WHERE request_id=v_id);
    ELSE RETURN jsonb_build_object('error','invalid_input');
   END CASE;
   IF NOT COALESCE(v_fact,FALSE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_workflows SET stage=x->>'next',revision=revision+1,attempts=0,last_error=NULL,lease_token=NULL,lease_until=NULL,next_run_at=v_now,updated_at=v_now WHERE request_id=v_id;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM certificate_receipts WHERE request_id=v_id) OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations WHERE request_id=v_id AND state='issued') OR EXISTS(SELECT 1 FROM certificate_txt_operations WHERE request_id=v_id AND state NOT IN('cleaned','not_required')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF w.deploy=1 AND (w.stage<>'loading' OR NOT COALESCE((e->>'until')::BIGINT>v_now,FALSE) OR NOT EXISTS(SELECT 1 FROM machine_runtime m JOIN machine_presence_runtime presence ON presence.machine_id=m.id JOIN node_certificate_selections selection ON selection.node_id=c.node_id WHERE m.id=c.machine_id AND selection.request_id=v_id AND m.desired_revision=(e->>'desired_revision')::BIGINT AND m.heartbeat::JSONB IS NOT DISTINCT FROM (e->>'heartbeat')::JSONB AND m.last_received_at IS NOT DISTINCT FROM e->>'last_received_at' AND presence.payload::JSONB IS NOT DISTINCT FROM (e->>'presence')::JSONB)) OR w.deploy=0 AND w.stage<>'delivery' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE certificate_workflows SET state='completed',last_error=NULL,revision=revision+1,lease_token=NULL,lease_until=NULL,updated_at=v_now WHERE request_id=v_id;
   UPDATE certificate_tasks SET completed_at=v_now,updated_at=v_now WHERE id=v_id AND completed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'workflow completion conflict' USING ERRCODE='23514';END IF;
   v_audit:='node.certificate_completed';
  END IF;
 ELSE RETURN jsonb_build_object('error','invalid_input');
 END IF;
 IF v_audit IS NOT NULL THEN INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) VALUES(x->>'audit_id',c.owner_id,v_audit,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),v_id);END IF;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE FUNCTION certificate_automatic_renewal_v1() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
BEGIN
  INSERT INTO certificate_renewal_policies(
    node_id,owner_id,base_request_id,creator_key_hash,submitter_kind,state,revision,next_run_at,created_at,updated_at
  )
  SELECT NEW.node_id,NEW.owner_id,NEW.id,NEW.creator_key_hash,w.submitter_kind,'active',1,
    floor(valid_from + (valid_to - valid_from) * 2 / 3),NEW.completed_at,NEW.completed_at
  FROM certificate_workflows w
  JOIN (
    SELECT request_id,
      extract(epoch FROM (receipt_json::JSONB->'certificate'->>'not_before')::TIMESTAMPTZ) AS valid_from,
      extract(epoch FROM (receipt_json::JSONB->'certificate'->>'not_after')::TIMESTAMPTZ) AS valid_to
    FROM certificate_issuance_operations WHERE request_id=NEW.id AND state='issued'
  ) i ON i.request_id=w.request_id
  WHERE w.request_id=NEW.id AND w.state='completed' AND w.deploy=1 AND valid_to>valid_from
    AND COALESCE(
      w.renewal_policy_revision,
      CASE WHEN EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.binding_id=NEW.id AND sd.node_id=NEW.node_id) THEN 0 END
    )=COALESCE((SELECT revision FROM certificate_renewal_policies WHERE node_id=NEW.node_id),0)
  ON CONFLICT(node_id) DO UPDATE SET
    base_request_id=excluded.base_request_id,creator_key_hash=excluded.creator_key_hash,
    submitter_kind=excluded.submitter_kind,state='active',revision=certificate_renewal_policies.revision+1,
    next_run_at=excluded.next_run_at,active_request_id=NULL,last_error=NULL,updated_at=excluded.updated_at
  WHERE certificate_renewal_policies.revision=(SELECT renewal_policy_revision FROM certificate_workflows WHERE request_id=NEW.id);
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER certificate_automatic_renewal AFTER UPDATE OF completed_at ON certificate_tasks
FOR EACH ROW WHEN (OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL AND NEW.renewal_node_id IS NULL)
EXECUTE FUNCTION certificate_automatic_renewal_v1();

REVOKE ALL ON FUNCTION certificate_automatic_renewal_v1() FROM PUBLIC;
DO $roles$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT EXECUTE ON FUNCTION certificate_automatic_renewal_v1() TO service_role;
 END IF;
END;
$roles$;
