CREATE OR REPLACE FUNCTION group_change_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;v_id TEXT:=p_input->>'id';cfg JSONB:=p_input->'input';members_input JSONB;current_snapshot JSONB;result JSONB;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'groups:manage','groups',v_id);
 IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='group_snapshot' OR p_input->>'snapshot' IS NOT NULL THEN
  current_snapshot:=group_snapshot_v1(p,v_id);
  IF current_snapshot IS NULL THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='group_snapshot' THEN RETURN jsonb_build_object('data',current_snapshot::TEXT);END IF;
  IF current_snapshot IS DISTINCT FROM (p_input->>'snapshot')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='group_delete' AND p_input->>'snapshot' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 members_input:=CASE WHEN p_action='group_members' THEN p_input->'member_ids' ELSE cfg->'member_ids' END;
 IF members_input IS NOT NULL AND ((SELECT count(*) FROM members WHERE status='active' AND id IN(SELECT jsonb_array_elements_text(members_input)))<>jsonb_array_length(members_input) OR (p_action='group_update' AND cfg->>'status'<>'active')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 CASE p_action
 WHEN 'group_update' THEN
  UPDATE member_groups SET name=cfg->>'name',status=cfg->>'status',revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER AND (members_input IS NULL OR status='active');
 WHEN 'group_members' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER AND status='active';
 WHEN 'group_delete' THEN
  UPDATE member_groups SET revision=revision+1 WHERE id=v_id AND revision=(p_input->>'revision')::INTEGER;
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='group_delete' THEN
  UPDATE sources s SET visibility=CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END,
    sharing=jsonb_set(jsonb_set(sharing,'{visibility}',to_jsonb(CASE WHEN jsonb_array_length(sharing->'groups')=1 THEN 'private' ELSE visibility END)),'{groups}',(SELECT COALESCE(jsonb_agg(x),'[]'::JSONB) FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'<>v_id)),revision=revision+1
    WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') x WHERE x->>'id'=v_id);
  DELETE FROM member_group_members WHERE group_id=v_id;
  DELETE FROM member_groups WHERE id=v_id;
 ELSIF members_input IS NOT NULL THEN
  DELETE FROM member_group_members WHERE group_id=v_id;
  INSERT INTO member_group_members(group_id,member_id) SELECT v_id,jsonb_array_elements_text(members_input);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE p_action WHEN 'group_delete' THEN 'group.deleted' WHEN 'group_members' THEN 'group.members_updated' ELSE 'group.updated' END,v_id,p_input->>'created_at',p_request_id);
 RETURN jsonb_build_object('data',result);
END $fn$;

CREATE OR REPLACE FUNCTION source_write_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;
 v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_id TEXT:=p_input->>'id';
 v_source JSONB:=p_input->'source';v_snapshot JSONB:=p_input->'snapshot';v_plan JSONB:=p_input->'plan';
 r JSONB:=p_input->'receipt';cfg usage_policy%ROWTYPE;v_group JSONB;v_old sources%ROWTYPE;
 v_policy JSONB:=COALESCE(p_input->'distribution','{"enabled":false,"max_unique_ips":5,"window_seconds":21600}'::JSONB);
BEGIN
 IF p_action NOT IN('source_create','source_replace') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p->>'kind'='source_refresh' AND (p_action<>'source_replace' OR p_input->'edit' IS NOT NULL OR p_input->'job' IS NULL OR p_input->'job'->>'refresh_generation' IS DISTINCT FROM p->'authority'->>'generation' OR p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO actor FROM source_actor_v1(p,v_now,'sources:write',CASE WHEN p_action='source_replace' THEN v_id END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO STRICT cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 IF p_action='source_create' THEN
  IF v_source->>'kind' NOT IN('manual','subscription_url') OR v_source->>'owner_id' IS DISTINCT FROM actor.id OR v_source->>'id' IS DISTINCT FROM v_id OR v_source->>'snapshot_id' IS DISTINCT FROM v_snapshot->>'id' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT count(*) FROM sources WHERE owner_id=actor.id AND kind<>'managed' AND deleted_at IS NULL)>=cfg.sources_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF v_source->>'kind'='subscription_url' AND (p_input->>'sealed_url' IS NULL OR p_input->'job'->>'source_id' IS DISTINCT FROM v_id OR p_input->'job'->>'authorization_sealed' IS NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,status,snapshot_id,created_at)
   VALUES(v_id,actor.id,v_source->>'name',v_source->>'kind',v_source->'sharing'->>'visibility',v_source->'sharing',v_source->'record','active',v_snapshot->>'id',v_source->>'created_at');
  INSERT INTO source_limit_groups(id,owner_id,enabled,max_unique_ips,window_seconds) VALUES(v_id,actor.id,(v_policy->>'enabled')::BOOLEAN::INTEGER,(v_policy->>'max_unique_ips')::INTEGER,(v_policy->>'window_seconds')::INTEGER);
  INSERT INTO source_limit_bindings VALUES(v_id,v_id);
  FOR v_group IN SELECT value FROM jsonb_array_elements(v_source->'sharing'->'groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=v_group->>'id' AND status='active' FOR SHARE) THEN RAISE EXCEPTION 'revision_conflict';END IF;
  END LOOP;
 ELSE
  SELECT * INTO v_old FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF v_old.kind='managed' OR (v_old.kind='subscription_url' AND (p_input->'remote' IS NULL OR p_input->'job' IS NULL)) THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
  IF v_old.kind='subscription_url' AND v_old.refresh_paused THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF v_old.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR v_old.status<>'active' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'edit' IS NOT NULL THEN
   IF v_old.kind<>'manual' OR p_input->'edit'->>'action' NOT IN('source.node_added','source.node_updated','source.node_deleted') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   IF p_input->'edit'->>'action' IN('source.node_updated','source.node_deleted') AND (p_input->'edit'->'impact' IS NULL OR source_impact_v1(v_id,p_input->'edit'->'impact'->>'nodeId') IS DISTINCT FROM p_input->'edit'->'impact'->'snapshot') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_input->'edit'->>'action'='source.node_added' AND (r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'source' OR r->>'resource_id' IS DISTINCT FROM v_id OR r->>'response_json' IS NULL OR r->>'response_sealed' IS NOT NULL) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
  IF p_input->'job' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=p_input->'job'->>'id' AND j.source_id=v_id AND j.expected_revision=v_old.revision AND j.state='running' AND j.lease_token=p_input->'job'->>'lease_token' AND j.lease_until>v_now AND j.refresh_generation IS NOT DISTINCT FROM (p_input->'job'->>'refresh_generation')::INTEGER AND (j.refresh_generation IS NULL OR EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=v_id AND rs.generation=j.refresh_generation AND source_refresh_valid_v1(rs,v_now))) FOR UPDATE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   UPDATE source_sync_jobs SET previous_snapshot_id=v_old.snapshot_id WHERE id=p_input->'job'->>'id';
  END IF;
  UPDATE sources SET snapshot_id=v_snapshot->>'id',revision=revision+1 WHERE id=v_id;
 END IF;
 INSERT INTO source_snapshots(id,source_id,sealed_nodes,safe_nodes,created_at) VALUES(v_snapshot->>'id',v_id,v_snapshot->>'sealed_nodes',(v_snapshot->>'safe_nodes')::JSONB,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
 PERFORM source_identity_commit_v1(actor.id,v_id,v_snapshot->>'id',v_plan);
 IF p_action='source_create' THEN
  IF v_source->>'kind'='subscription_url' THEN
   INSERT INTO source_remote(source_id,sealed_url,input_format,sealed_headers,header_names) VALUES(v_id,p_input->>'sealed_url',v_source->'remote'->>'input_format',p_input->>'sealed_headers',v_source->'remote'->'header_names');
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,authorization_sealed,created_at) VALUES(p_input->'job'->>'id',v_id,1,'queued',p_input->'job'->>'authorization_sealed',v_now);
  END IF;
  IF v_source->'remote'->'refresh'->>'interval_seconds' IS NOT NULL THEN PERFORM source_refresh_configure_v1(p,v_id,(v_source->'remote'->'refresh'->>'interval_seconds')::INTEGER,v_now);END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'edit'->>'action'='source.node_added' THEN
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','source',v_id,r->>'response_json',NULL,(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
 IF p_action='source_replace' AND p_input->'remote' IS NOT NULL THEN
  UPDATE source_remote SET sealed_url=COALESCE(p_input->'remote'->>'sealedUrl',sealed_url),sealed_headers=COALESCE(p_input->'remote'->>'sealedHeaders',sealed_headers),header_names=COALESCE(p_input->'remote'->'headerNames',header_names),format=p_input->'remote'->>'format',subscription_usage=p_input->'remote'->'usage',last_success_at=v_now,checked_at=v_now,last_error=NULL WHERE source_id=v_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF p_input->'remote'->>'sealedUrl' IS NOT NULL OR p_input->'remote'->>'sealedHeaders' IS NOT NULL THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
  PERFORM source_refresh_finish_v1(p_input->'job',TRUE,NULL,v_now);
  UPDATE source_sync_jobs SET result_snapshot_id=v_snapshot->>'id',state='succeeded',finished_at=v_now,authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE id=p_input->'job'->>'id';
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->'job'->>'id',actor.id,'source.sync_succeeded',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id') ON CONFLICT(id) DO NOTHING;
 END IF;
 IF stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id,resource_revision) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_create' THEN 'source.created' ELSE COALESCE(p_input->'edit'->>'action','source.nodes_replaced') END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id,p_input->'job'->>'id',CASE WHEN p_action='source_replace' THEN (p_input->>'revision')::INTEGER+1 END);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;
 RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION source_edit_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;current_source sources%ROWTYPE;
 v_id TEXT:=p_input->>'id';edit JSONB:=p_input->'edit';sharing_changed BOOLEAN;g JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_update','source_record','source_metadata') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:write','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO current_source FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF current_source.kind='managed' AND p_action='source_record' THEN RETURN jsonb_build_object('error','source_kind_mismatch');END IF;
 IF current_source.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='source_metadata' THEN
  IF current_source.status<>'active' OR NOT (EXISTS(SELECT 1 FROM source_snapshots snap,jsonb_array_elements(snap.safe_nodes) node WHERE snap.id=current_source.snapshot_id AND snap.source_id=v_id AND node->>'id'=p_input->>'node_id') OR (current_source.kind='managed' AND EXISTS(SELECT 1 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id WHERE b.source_id=v_id AND n.id=p_input->>'node_id' AND n.archived_at IS NULL))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'source' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_id OR p_input->'receipt'->>'response_json' IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE sources SET revision=revision+1 WHERE id=v_id;
  INSERT INTO source_node_metadata(source_id,node_id,region,tags,blocked_hostnames) VALUES(v_id,p_input->>'node_id',p_input->'metadata'->>'region',p_input->'metadata'->'tags',COALESCE(p_input->'metadata'->'blocked_hostnames','[]'::JSONB)) ON CONFLICT(source_id,node_id) DO UPDATE SET region=excluded.region,tags=excluded.tags,blocked_hostnames=excluded.blocked_hostnames;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','source',v_id,p_input->'receipt'->>'response_json',NULL,(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 ELSIF p_action='source_record' THEN
  UPDATE sources SET record=p_input->'record',revision=revision+1 WHERE id=v_id;
 ELSE
  sharing_changed:=current_source.sharing IS DISTINCT FROM edit->'sharing';
  IF sharing_changed THEN
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=g->>'id' AND status='active' FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',purposes=COALESCE(edit->'purposes',purposes),visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=CASE WHEN kind='managed' THEN record ELSE COALESCE(edit->'record',record) END,revision=revision+1 WHERE id=v_id;
 END IF;
 IF p_action='source_update' THEN UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);END IF;
 IF p_action='source_update' AND current_source.status IS DISTINCT FROM edit->>'status' THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_metadata' THEN 'source.node_metadata_updated' WHEN p_action='source_record' THEN 'source.record_updated' ELSE 'source.updated' END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_sharing_state_v1(p_source TEXT,p_sharing JSONB) RETURNS JSONB
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT jsonb_build_object(
 'members',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'status',status) ORDER BY id) FROM members),'[]'::JSONB),
 'groups',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'revision',g.revision,'status',g.status,'members',COALESCE((SELECT jsonb_agg(member_id ORDER BY member_id) FROM member_group_members WHERE group_id=g.id),'[]'::JSONB)) ORDER BY g.id) FROM member_groups g WHERE g.id IN(SELECT value->>'id' FROM jsonb_array_elements(p_sharing->'groups') UNION SELECT value->>'id' FROM sources s,jsonb_array_elements(s.sharing->'groups') WHERE s.id=p_source)),'[]'::JSONB));
$fn$;

CREATE OR REPLACE FUNCTION source_sharing_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; actor members%ROWTYPE; src sources%ROWTYPE; v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_id TEXT:=p_input->>'id'; proposal JSONB:=p_input->'proposal'; snapshot JSONB:=p_input->'snapshot'; audience JSONB; item JSONB; g source_limit_groups%ROWTYPE;
BEGIN
 IF p_action NOT IN('sharing_inspect','sharing_save','sharing_policy_assert') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:share','sources',v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO src FROM sources WHERE id=v_id AND owner_id=actor.id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF src.kind='managed' AND (p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF p_action='sharing_inspect' THEN
  RETURN jsonb_build_object('data',jsonb_build_object('id',src.id,'revision',src.revision,'kind',src.kind,'status',src.status,'distribution_paused',CASE WHEN src.distribution_paused THEN 1 ELSE 0 END,'sharing',src.sharing::TEXT,'audience_state',source_sharing_state_v1(v_id,proposal->'sharing')::TEXT));
 END IF;
 IF p_action='sharing_save' THEN
  IF src.revision IS DISTINCT FROM (snapshot->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF snapshot->>'audience_state' IS NOT NULL AND source_sharing_state_v1(v_id,proposal->'sharing') IS DISTINCT FROM (snapshot->>'audience_state')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='sharing_save' THEN
 FOR item IN SELECT value FROM jsonb_array_elements(proposal->'sharing'->'groups') LOOP
  IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=item->>'id' AND status='active' FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 END IF;
 IF p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:policy','sources',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id WHERE b.source_id=v_id AND lg.id=p_input->'group'->>'id' AND lg.owner_id=actor.id FOR UPDATE OF lg;
  IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='sharing_policy_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF NOT EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=(p_input->>'account_revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_input->'account_groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM source_limit_groups WHERE id=item->>'id' AND owner_id=item->>'owner_id' AND revision=(item->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  UPDATE source_limit_groups SET enabled=CASE WHEN (proposal->'distribution'->'policy'->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(proposal->'distribution'->'policy'->>'max_unique_ips')::INTEGER,window_seconds=(proposal->'distribution'->'policy'->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 END IF;
 UPDATE sources SET visibility=proposal->'sharing'->>'visibility',sharing=proposal->'sharing',revision=revision+1 WHERE id=v_id;
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sharing_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_usage_members_v1(p_id TEXT) RETURNS SETOF JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 WITH refs AS (
 SELECT sub.owner_id AS member_id,count(*) FILTER(WHERE sub.status='active') AS active_subscriptions,count(*) FILTER(WHERE sub.status='paused') AS paused_subscriptions FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=p_id) GROUP BY sub.owner_id
 ),recipients AS (SELECT member_id FROM refs UNION SELECT member_id FROM source_usage_summaries WHERE source_id=p_id),paths AS (
 SELECT m.id AS member_id,m.display_name,m.status AS member_status,COALESCE(r.active_subscriptions,0) AS active_subscriptions,COALESCE(r.paused_subscriptions,0) AS paused_subscriptions,u.first_distributed_at,u.last_distributed_at,COALESCE(u.distribution_count,0) AS distribution_count,m.id=s.owner_id AS is_owner,COALESCE(s.sharing->'excluded_member_ids' ? m.id,FALSE) AS excluded,s.status,s.distribution_paused,s.visibility,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.id),'[]'::JSONB) FROM jsonb_array_elements(s.sharing::JSONB->'groups') sg JOIN member_groups g ON g.id=sg->>'id' AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=m.id) AS groups
 FROM recipients x JOIN members m ON m.id=x.member_id CROSS JOIN sources s LEFT JOIN refs r ON r.member_id=m.id LEFT JOIN source_usage_summaries u ON u.source_id=s.id AND u.member_id=m.id WHERE s.id=p_id
 ),annotated AS (
 SELECT p.*,CASE WHEN member_status<>'active' THEN 'member_inactive' WHEN status<>'active' THEN 'source_archived' WHEN distribution_paused THEN 'distribution_paused' WHEN is_owner THEN 'available' WHEN excluded THEN 'excluded' WHEN visibility='private' THEN 'private' WHEN visibility='circle' OR (visibility='groups' AND jsonb_array_length(groups)>0) THEN 'available' ELSE 'not_in_shared_group' END AS reason FROM paths p
 ) SELECT jsonb_build_object('member_id',member_id,'display_name',display_name,'active_subscriptions',active_subscriptions,'paused_subscriptions',paused_subscriptions,'first_distributed_at',first_distributed_at,'last_distributed_at',last_distributed_at,'distribution_count',distribution_count,'is_excluded',excluded AND NOT is_owner,'access_reason',reason,'current_access',CASE WHEN reason='available' THEN 'available' ELSE 'unavailable' END,
 'authorization',CASE WHEN member_status<>'active' THEN jsonb_build_object('kind','none') WHEN is_owner THEN jsonb_build_object('kind','owner') WHEN excluded THEN jsonb_build_object('kind','none') WHEN visibility='circle' THEN jsonb_build_object('kind','circle') WHEN visibility='groups' AND jsonb_array_length(groups)>0 THEN jsonb_build_object('kind','groups','groups',groups) ELSE jsonb_build_object('kind','none') END) FROM annotated;
$fn$;

-- The live member-group roster already controls every source read and delivery.
UPDATE sources s SET sharing=jsonb_set(s.sharing,'{groups}',(
 SELECT jsonb_agg(jsonb_build_object('id',item->>'id') ORDER BY ordinal)
 FROM jsonb_array_elements(s.sharing->'groups') WITH ORDINALITY AS g(item,ordinal)
))
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(s.sharing->'groups') item WHERE item ? 'member_ids' OR item ? 'revision');

DROP TABLE source_group_grants;
