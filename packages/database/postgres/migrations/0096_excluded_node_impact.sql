CREATE OR REPLACE FUNCTION source_impact_v1(p_id TEXT,p_node TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object('revision',s.revision,'managed_nodes',(SELECT count(*) FROM source_managed_nodes WHERE source_id=s.id),
 'dependencies',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',sub.id,'owner_id',sub.owner_id,'member_name',COALESCE(m.display_name,sub.owner_id),'revision',sub.revision,'status',sub.status,'fixed',CASE WHEN EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND j->'selector'->>'mode'='fixed' AND (p_node IS NULL OR j->'selector'->'node_ids' ? p_node)) THEN 1 ELSE 0 END) ORDER BY sub.id),'[]'::JSONB)::TEXT FROM subscriptions sub LEFT JOIN members m ON m.id=sub.owner_id WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=s.id AND (p_node IS NULL OR (j->'selector'->>'mode' IN('all','rules') AND NOT COALESCE(j->'selector'->'excluded_node_ids' ? p_node,false)) OR j->'selector'->'node_ids' ? p_node))),
 'jobs',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',j.id,'state',j.state) ORDER BY j.id),'[]'::JSONB)::TEXT FROM source_sync_jobs j WHERE j.source_id=s.id AND j.state IN('queued','running')))
 FROM sources s WHERE s.id=p_id AND s.deleted_at IS NULL;
$fn$;
CREATE OR REPLACE FUNCTION node_archive_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;m machines%ROWTYPE;n node_instances%ROWTYPE;v_revision BIGINT;v_pending BOOLEAN;v_affected_count BIGINT;v_affected JSONB;v_retained INTEGER;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_created TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'authenticated','machines',p_input->>'machine_id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'machine_id' AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='node_archive' OR COALESCE((p_input->>'conflict_on_missing')::BOOLEAN,FALSE) THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT * INTO n FROM node_instances WHERE id=p_input->>'node_id' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='node_archive' OR COALESCE((p_input->>'conflict_on_missing')::BOOLEAN,FALSE) THEN 'revision_conflict' ELSE 'not_found' END);END IF;
 SELECT max(revision) INTO v_revision FROM node_config_versions WHERE node_id=n.id AND sealed=1;
 v_pending:=EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN('pending','submitting','unconfirmed'));
 SELECT COALESCE((SELECT jsonb_array_length(records::JSONB) FROM node_domain_bindings WHERE node_id=n.id),0) INTO v_retained;
 IF p_action='node_archive_impact' THEN
  WITH affected AS (
   SELECT member.id,member.display_name FROM members member WHERE member.status='active' AND member.id IN(
    SELECT g.member_id FROM node_version_members g WHERE g.node_id=n.id AND g.revision=v_revision
    UNION SELECT sub.owner_id FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) input
     JOIN source_managed_nodes binding ON binding.source_id=input->>'source_id' AND binding.node_id=n.id
     WHERE (input->'selector'->>'mode' IN('all','rules') AND NOT COALESCE(input->'selector'->'excluded_node_ids' ? n.id,false)) OR input->'selector'->'node_ids' ? n.id
   )
  ) SELECT (SELECT count(*) FROM affected),
   (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page.id),'[]'::JSONB) FROM(SELECT * FROM affected ORDER BY id LIMIT 50) page)
   INTO v_affected_count,v_affected;
  RETURN jsonb_build_object('data',jsonb_build_object('node_id',n.id,'node_revision',v_revision,'machine_revision',m.revision,'can_archive',n.archived_at IS NULL AND NOT v_pending AND m.enrollment_state IN('paired','revoked'),'dns_operation_pending',v_pending,'retained_dns_records',v_retained,'affected_members',v_affected,'affected_member_count',v_affected_count));END IF;
 IF p_action<>'node_archive' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_pending THEN RETURN jsonb_build_object('error','node_dns_pending');END IF;
 IF v_retained>0 AND NOT COALESCE((p_input->>'retain_dns_records')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','dns_retention_confirmation_required');END IF;
 IF m.revision IS DISTINCT FROM (p_input->>'machine_revision')::BIGINT OR v_revision IS DISTINCT FROM (p_input->>'node_revision')::BIGINT OR m.desired_revision>=9007199254740991 OR m.enrollment_state NOT IN('paired','revoked') OR n.archived_at IS NOT NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,v_now,'node_archived' FROM node_domain_bindings WHERE node_id=n.id;
 DELETE FROM node_domain_bindings WHERE node_id=n.id;
 UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=n.id);
 DELETE FROM source_managed_nodes WHERE node_id=n.id;
 UPDATE node_instances SET archived_at=v_created WHERE id=n.id;
 DELETE FROM node_listeners WHERE node_id=n.id;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.archived',n.id,v_created,p_request_id);
 RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
END $fn$;
