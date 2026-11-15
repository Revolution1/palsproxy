-- Managed sources use current Agent configuration and current sharing, never a static credential snapshot.
CREATE FUNCTION managed_source_actor_v1(p JSONB) RETURNS SETOF members LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
BEGIN
 IF p->>'kind'='subscription' THEN RETURN QUERY SELECT * FROM subscription_actor_v1(p);
 ELSIF p->>'kind'='subscription_generation' THEN RETURN QUERY SELECT * FROM generation_actor_v1(p);
 ELSE RETURN QUERY SELECT * FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');END IF;
END $fn$;
CREATE FUNCTION managed_source_current_v1(p JSONB,g JSONB,p_now BIGINT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE actor members%ROWTYPE;v_now BIGINT:=COALESCE(p_now,floor(extract(epoch FROM clock_timestamp())*1000));v_low TEXT;v_high TEXT;
BEGIN
 SELECT * INTO actor FROM managed_source_actor_v1(p);IF NOT FOUND THEN RETURN FALSE;END IF;
 IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=g->>'source_id' AND s.revision=(g->>'source_revision')::BIGINT AND s.kind='managed' AND s.status='active' AND NOT s.distribution_paused AND s.deleted_at IS NULL AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id)) FOR SHARE) THEN RETURN FALSE;END IF;
 IF jsonb_typeof(g->'nodes') IS DISTINCT FROM 'array' OR jsonb_array_length(g->'nodes') NOT BETWEEN 1 AND 100 THEN RETURN FALSE;END IF;
 v_low:=to_char(to_timestamp((v_now-90000)::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_high:=to_char(to_timestamp(v_now::DOUBLE PRECISION/1000) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'nodes') j WHERE NOT EXISTS(
 SELECT 1 FROM source_managed_nodes b JOIN sources s ON s.id=b.source_id JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.revision=(j->>'node_revision')::BIGINT AND v.sealed=1
 WHERE b.source_id=g->>'source_id' AND n.id=j->>'node_id' AND n.machine_id=j->>'machine_id' AND m.owner_id=s.owner_id AND n.archived_at IS NULL AND n.paused=0 AND m.enrollment_state='paired'
 AND m.revision=(j->>'machine_revision')::BIGINT AND m.desired_revision=(j->>'desired_revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id)
 AND m.last_received_at>=v_low AND m.last_received_at<=v_high AND m.heartbeat::JSONB->>'core_state'='running' AND (m.heartbeat::JSONB->>'applied_revision')::BIGINT=m.desired_revision));
END $fn$;
CREATE FUNCTION managed_source_v1(p_action TEXT,x JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';actor members%ROWTYPE;s sources%ROWTYPE;result JSONB;
BEGIN
 IF p_action='managed_source_assert' THEN
  IF NOT managed_source_current_v1(p,x->'expected',(x->>'now')::BIGINT) THEN RETURN jsonb_build_object('error','managed_source_changed');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 SELECT * INTO actor FROM managed_source_actor_v1(p);IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO s FROM sources src WHERE src.id=x->>'id' AND src.kind='managed' AND src.status='active' AND NOT src.distribution_paused AND src.deleted_at IS NULL AND source_visible_v1(src,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 AND (p->>'kind' NOT IN('subscription','subscription_generation') OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=src.id)) FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO result FROM(
 SELECT n.id AS node_id,n.name,n.machine_id,m.revision AS machine_revision,m.desired_revision,v.revision,v.config_ciphertext,(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids
 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE b.source_id=s.id AND m.owner_id=s.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id) ORDER BY n.id LIMIT 101)row;
 IF jsonb_array_length(result)>100 THEN RETURN jsonb_build_object('error','node_configuration_unavailable');END IF;
 RETURN jsonb_build_object('data',jsonb_build_object('source',jsonb_build_object('id',s.id,'revision',s.revision),'nodes',result));
END $fn$;
DO $roles$ DECLARE f TEXT;r TEXT;BEGIN
 FOREACH f IN ARRAY ARRAY['managed_source_actor_v1(JSONB)','managed_source_current_v1(JSONB,JSONB,BIGINT)','managed_source_v1(TEXT,JSONB)'] LOOP
 EXECUTE 'REVOKE ALL ON FUNCTION '||f||' FROM PUBLIC';
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f,r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION '||f||' TO service_role';END IF;
 END LOOP;
END $roles$;

CREATE OR REPLACE FUNCTION source_read_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_key TEXT;owned_write BOOLEAN:=FALSE;
BEGIN
 IF p_action NOT IN('sources_list','source_snapshot') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 IF p->>'kind'='subscription_generation' THEN SELECT * INTO actor FROM generation_actor_v1(p);ELSIF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE
 SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');
 IF NOT FOUND AND COALESCE((p_input->>'allow_owned_write')::BOOLEAN,FALSE) THEN
  SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:write');
  owned_write:=TRUE;
 END IF;
 END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN v_key:=p->>'key_id';END IF;
 IF p_action='source_snapshot' THEN
  SELECT jsonb_build_object('id',n.id,'sealed_nodes',n.sealed_nodes,'safe_nodes',n.safe_nodes::TEXT) INTO result
  FROM source_snapshots n JOIN sources s ON s.id=n.source_id
  WHERE s.id=p_input->>'source_id' AND n.id=p_input->>'snapshot_id' AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id WHEN owned_write THEN s.owner_id=actor.id AND source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM api_keys k WHERE k.id=v_key AND k.member_id=actor.id AND k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) ELSE source_visible_v1(s,actor.id,v_key) END);
 ELSE
  WITH page AS MATERIALIZED(
   SELECT s.*,m.display_name,CASE WHEN s.kind='managed' THEN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',ni.id,'name',ni.name,'protocol',CASE ni.protocol WHEN 'shadowsocks' THEN 'ss' ELSE ni.protocol END) ORDER BY ni.id),'[]'::JSONB) FROM source_managed_nodes mb JOIN node_instances ni ON ni.id=mb.node_id WHERE mb.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0) ELSE n.safe_nodes END AS safe_nodes FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_snapshots n ON n.id=s.snapshot_id AND n.source_id=s.id
   WHERE (s.kind='managed' OR n.id IS NOT NULL) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id WHEN owned_write THEN s.owner_id=actor.id AND source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM api_keys k WHERE k.id=v_key AND k.member_id=actor.id AND k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) ELSE source_visible_v1(s,actor.id,v_key) END)
   AND (CASE WHEN p_input->>'id' IS NULL THEN s.id>COALESCE(p_input->>'cursor','') ELSE s.id=p_input->>'id' END)
   AND (p_input->>'owner_id' IS NULL OR s.owner_id=p_input->>'owner_id')
   AND (p_input->>'q' IS NULL OR strpos(lower(s.name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'kind' IS NULL OR s.kind=p_input->>'kind')
   AND (p_input->>'status' IS NULL OR s.status=p_input->>'status')
   AND (COALESCE(p_input->>'view','all') NOT IN('mine','shared') OR s.owner_id=actor.id)
   AND (COALESCE(p_input->>'view','all')<>'friends' OR s.owner_id<>actor.id)
   AND (COALESCE(p_input->>'view','all') NOT IN('shared','visible_shared') OR (s.visibility<>'private' AND s.status='active'))
   ORDER BY s.id LIMIT 51
  ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'owner_id',s.owner_id,'owner_name',s.display_name,'name',s.name,'kind',s.kind,'sharing',s.sharing,'record',CASE WHEN s.kind='managed' THEN (SELECT machine.record::JSONB FROM machine_managed_sources link JOIN machines machine ON machine.id=link.machine_id AND machine.owner_id=s.owner_id WHERE link.source_id=s.id) ELSE s.record END,'status',s.status,'revision',s.revision,'snapshot_id',s.snapshot_id,'created_at',s.created_at,'refresh_paused',s.refresh_paused,'distribution_paused',s.distribution_paused,'managed_machine_id',(SELECT machine_id FROM machine_managed_sources WHERE source_id=s.id),'remote',(SELECT jsonb_build_object('last_success_at',r.last_success_at,'checked_at',r.checked_at,'last_error',r.last_error,'format',r.format,'input_format',r.input_format,'header_names',r.header_names,'sync',(SELECT jsonb_build_object('id',j.id,'state',j.state,'created_at',j.created_at,'started_at',j.started_at,'finished_at',j.finished_at,'error_code',j.error_code,'eligible_at',CASE WHEN j.state='queued' OR (j.state='running' AND j.lease_until<=extract(epoch FROM clock_timestamp())) THEN (SELECT CASE WHEN a.attempted_at+u.refresh_minutes*60>extract(epoch FROM clock_timestamp()) THEN a.attempted_at+u.refresh_minutes*60 ELSE NULL END FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=s.id) ELSE NULL END) FROM source_sync_jobs j WHERE j.source_id=s.id ORDER BY j.created_at DESC,j.ordinal DESC LIMIT 1)) || COALESCE((SELECT jsonb_build_object('refresh',jsonb_build_object('interval_seconds',CASE WHEN rs.status='disabled' THEN NULL ELSE rs.interval_seconds END,'status',rs.status,'authorization',CASE WHEN rs.delegate_key_id IS NULL THEN 'owner' ELSE 'key' END,'next_run_at',rs.next_run_at,'last_attempt_at',rs.last_attempt_at,'consecutive_failures',rs.consecutive_failures,'blocked_reason',rs.blocked_reason)) FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) FROM source_remote r WHERE r.source_id=s.id),'nodes',(SELECT COALESCE(jsonb_agg(node.value || CASE WHEN meta.node_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('metadata',jsonb_build_object('region',meta.region,'tags',meta.tags)) END ORDER BY node.ordinality),'[]'::JSONB) FROM jsonb_array_elements(s.safe_nodes) WITH ORDINALITY node(value,ordinality) LEFT JOIN source_node_metadata meta ON meta.source_id=s.id AND meta.node_id=node.value->>'id')) || COALESCE((SELECT jsonb_build_object('governance',jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at)) FROM source_governance g WHERE g.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) ORDER BY s.id),'[]'::JSONB) INTO result FROM page s;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;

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
  audience:=source_sharing_state_v1(v_id,proposal->'sharing');
  IF src.revision IS DISTINCT FROM (snapshot->>'revision')::INTEGER OR audience IS DISTINCT FROM (snapshot->>'audience_state')::JSONB THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p_action='sharing_policy_assert' OR proposal->'distribution'<>'null'::JSONB THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:policy','sources',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id WHERE b.source_id=v_id AND lg.id=p_input->'group'->>'id' AND lg.owner_id=actor.id FOR UPDATE OF lg;
  IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p->>'kind'='key' AND EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id=g.id AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='sharing_policy_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF NOT EXISTS(SELECT 1 FROM source_distribution_state WHERE id=1 AND revision=(p_input->>'account_revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_input->'account_groups') LOOP
   IF NOT EXISTS(SELECT 1 FROM source_limit_groups WHERE id=item->>'id' AND owner_id=item->>'owner_id' AND revision=(item->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  UPDATE source_limit_groups SET enabled=CASE WHEN (proposal->'distribution'->'policy'->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(proposal->'distribution'->'policy'->>'max_unique_ips')::INTEGER,window_seconds=(proposal->'distribution'->'policy'->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 END IF;
 UPDATE sources SET visibility=proposal->'sharing'->>'visibility',sharing=proposal->'sharing',revision=revision+1 WHERE id=v_id;
 DELETE FROM source_group_grants WHERE source_id=v_id;
 FOR item IN SELECT value FROM jsonb_array_elements(proposal->'sharing'->'groups') LOOP
  INSERT INTO source_group_grants SELECT v_id,item->>'id',value FROM jsonb_array_elements_text(item->'member_ids');
 END LOOP;
 UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'source.sharing_updated',v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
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
  INSERT INTO source_node_metadata(source_id,node_id,region,tags) VALUES(v_id,p_input->>'node_id',p_input->'metadata'->>'region',p_input->'metadata'->'tags') ON CONFLICT(source_id,node_id) DO UPDATE SET region=excluded.region,tags=excluded.tags;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','source',v_id,p_input->'receipt'->>'response_json',NULL,(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 ELSIF p_action='source_record' THEN
  UPDATE sources SET record=p_input->'record',revision=revision+1 WHERE id=v_id;
 ELSE
  sharing_changed:=current_source.sharing IS DISTINCT FROM edit->'sharing';
  IF sharing_changed AND p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys WHERE id=p->>'key_id' AND scopes::JSONB ? 'sources:share') THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF sharing_changed THEN
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=g->>'id' AND status='active' AND revision=(g->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(g->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g->>'id' AND gm.member_id=mid)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=CASE WHEN kind='managed' THEN record ELSE COALESCE(edit->'record',record) END,revision=revision+1 WHERE id=v_id;
  IF sharing_changed THEN
   DELETE FROM source_group_grants WHERE source_id=v_id;
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    INSERT INTO source_group_grants SELECT v_id,g->>'id',value FROM jsonb_array_elements_text(g->'member_ids');
   END LOOP;
  END IF;
 END IF;
 IF p_action='source_update' THEN UPDATE node_instances SET sharing_managed=1 WHERE id IN(SELECT node_id FROM source_managed_nodes WHERE source_id=v_id);END IF;
 IF p_action='source_update' AND current_source.status IS DISTINCT FROM edit->>'status' THEN PERFORM source_refresh_reconcile_v1(v_id,v_now);END IF;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='source_metadata' THEN 'source.node_metadata_updated' WHEN p_action='source_record' THEN 'source.record_updated' ELSE 'source.updated' END,v_id,to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION subscription_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;k api_keys%ROWTYPE;cfg usage_policy%ROWTYPE;old subscriptions%ROWTYPE;
 v_id TEXT:=p_input->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 v_scope TEXT; result JSONB; r JSONB:=p_input->'receipt'; rowdata JSONB:=p_input->'row';input JSONB:=p_input->'input';checks JSONB:=p_input->'checks';item JSONB;v_action TEXT;v_limit INTEGER;
BEGIN
 v_scope:=CASE WHEN p_action IN('subscription_list','subscription_read','subscription_history_read','subscription_history_assert','subscription_failures') THEN 'subscriptions:read' WHEN p_action IN('subscription_assert_link','subscription_rotate') THEN 'subscriptions:links' WHEN p_action='subscription_owned' THEN 'authenticated' ELSE 'subscriptions:write' END;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,v_scope,CASE WHEN p_action NOT IN('subscription_list','subscription_create','subscription_receipt','subscription_clean_receipts') THEN 'subscriptions' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 IF p_action='subscription_clean_receipts' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('subscription','subscription_restore') AND expires_at<v_now-86400 ORDER BY expires_at,id LIMIT v_limit);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='subscription_receipt' THEN
  SELECT to_jsonb(rc)||jsonb_build_object('available',CASE WHEN EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=rc.resource_id AND s.owner_id=actor.id AND (rc.resource_kind='subscription_restore' OR (s.revision=1 AND s.status='active')) AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts rc WHERE rc.id=p_input->>'receipt_id' AND rc.resource_kind IN('subscription','subscription_restore');
  RETURN jsonb_build_object('data',result);
 ELSIF p_action IN('subscription_list','subscription_read') THEN
  WITH selected AS MATERIALIZED(SELECT s.*,(SELECT COUNT(*)+1 FROM subscription_links l WHERE l.subscription_id=s.id) AS link_count FROM subscriptions s WHERE s.owner_id=actor.id AND (k.id IS NULL OR k.resource_policy::JSONB->'subscriptions'->'existing_ids' ? s.id)
   AND (v_id IS NULL OR s.id=v_id) AND (COALESCE(p_input->'filters'->>'q','')='' OR strpos(lower(s.name COLLATE "C"),lower((p_input->'filters'->>'q') COLLATE "C"))>0)
   AND (p_input->'filters'->>'status' IS NULL OR s.status=p_input->'filters'->>'status') AND (p_input->'filters'->>'target' IS NULL OR s.target=p_input->'filters'->>'target'))
  SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM (SELECT * FROM selected WHERE id>COALESCE(p_input->>'cursor','') ORDER BY id LIMIT 51)t),'[]'::JSONB),'total',(SELECT COUNT(*) FROM selected)) INTO result;
  RETURN jsonb_build_object('data',result);
 END IF;
 IF p_action<>'subscription_create' THEN
  SELECT * INTO old FROM subscriptions WHERE id=v_id AND owner_id=actor.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='subscription_owned' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
  IF p_action='subscription_history_latest' THEN SELECT to_jsonb(h) INTO result FROM subscription_history h WHERE subscription_id=v_id AND owner_id=actor.id ORDER BY revision DESC LIMIT 1;RETURN jsonb_build_object('data',result);END IF;
  IF p_action='subscription_failure_record' THEN
   IF p_input->>'action' NOT IN('update','restore') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
   INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||(p_input->>'action')||'_failed',v_id,v_time,p_input->>'code',p_request_id);
   RETURN jsonb_build_object('data',NULL);
  END IF;
  IF p_action='subscription_failures' THEN
   SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.id DESC),'[]'::JSONB) INTO result FROM (
    SELECT id,actor_id,action,created_at,error_code FROM audit_events WHERE resource_id=v_id AND actor_id=actor.id AND action IN('subscription.update_failed','subscription.restore_failed') AND (COALESCE(p_input->>'cursor','')='' OR (created_at,id)<(SELECT a.created_at,a.id FROM audit_events a WHERE a.id=p_input->>'cursor' AND a.resource_id=v_id AND a.actor_id=actor.id)) ORDER BY created_at DESC,id DESC LIMIT 51
   )t;RETURN jsonb_build_object('data',result);
  END IF;
  IF old.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='subscription_history_read' THEN
   SELECT jsonb_build_object('rows',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.revision DESC) FROM (SELECT * FROM subscription_history h WHERE h.subscription_id=v_id AND h.owner_id=actor.id AND (CASE WHEN p_input->>'history_id' IS NOT NULL THEN h.id=p_input->>'history_id' ELSE h.revision<COALESCE(NULLIF(p_input->>'cursor','')::BIGINT,9007199254740991) END) ORDER BY h.revision DESC LIMIT 51)t),'[]'::JSONB),'configurationRevision',(SELECT MAX(revision) FROM subscription_history WHERE subscription_id=v_id AND owner_id=actor.id)) INTO result;
   RETURN jsonb_build_object('data',result);
  END IF;
  IF p_action='subscription_history_assert' AND COALESCE((p_input->>'writing')::BOOLEAN,FALSE) AND NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'subscriptions:write','subscriptions',v_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p_action='subscription_assert_link' THEN RETURN jsonb_build_object('data',NULL);END IF;
 END IF;
 IF p_action IN('subscription_create','subscription_update') OR (p_action='subscription_history_assert' AND checks IS NOT NULL) THEN
  IF checks IS NULL OR jsonb_typeof(checks->'sources')<>'array' OR (p_action<>'subscription_history_assert' AND jsonb_array_length(checks->'sources')=0) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'managed') LOOP
   IF NOT managed_source_current_v1(p,item) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'recipes') LOOP
   IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'recipes:read','recipes',item->>'recipe_id')) OR NOT EXISTS(SELECT 1 FROM recipes a JOIN recipe_versions v ON v.recipe_id=a.id WHERE a.id=item->>'recipe_id' AND a.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF a,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  FOR item IN SELECT j.value FROM (VALUES (CASE WHEN p_action='subscription_create' THEN rowdata->>'template_recipe_id' ELSE input->'template'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'template_version' ELSE input->'template'->>'version' END,FALSE),(CASE WHEN p_action='subscription_create' THEN rowdata->>'script_recipe_id' ELSE input->'script'->>'recipe_id' END,CASE WHEN p_action='subscription_create' THEN rowdata->>'script_version' ELSE input->'script'->>'version' END,TRUE)) AS b(id,version,script) CROSS JOIN LATERAL (SELECT jsonb_build_object('id',b.id,'version',b.version,'script',b.script) AS value) j WHERE b.id IS NOT NULL LOOP
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'recipes') c WHERE c->>'recipe_id'=item->>'id' AND c->>'version'=item->>'version') OR ((item->>'script')::BOOLEAN AND NOT EXISTS(SELECT 1 FROM recipes WHERE id=item->>'id' AND kind='script')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  END LOOP;
  IF jsonb_array_length(checks->'sources')>0 AND NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,k.id) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN p_action='subscription_create' THEN (rowdata->>'inputs')::JSONB ELSE input->'inputs' END) i WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'sources') c WHERE c->>'id'=i->>'source_id')) THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF checks->'readSubscription' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'subscriptions:read','subscriptions',checks->'readSubscription'->>'id')) OR NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=checks->'readSubscription'->>'id' AND owner_id=actor.id AND revision=(checks->'readSubscription'->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
 END IF;
 IF p_action='subscription_history_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
 CASE p_action
 WHEN 'subscription_create' THEN
  IF rowdata->>'owner_id' IS DISTINCT FROM actor.id OR rowdata->>'id' IS DISTINCT FROM v_id OR r->>'resource_kind' IS DISTINCT FROM 'subscription' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  IF (SELECT COUNT(*) FROM subscriptions WHERE owner_id=actor.id)>=cfg.subscriptions_per_member THEN RETURN jsonb_build_object('error','usage_resource_limit');END IF;
  IF k.id IS NOT NULL AND (NOT COALESCE((k.resource_policy::JSONB->'subscriptions'->>'allow_create')::BOOLEAN,FALSE) OR COALESCE(jsonb_array_length(k.resource_policy::JSONB->'subscriptions'->'existing_ids'),0)>=100) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  INSERT INTO subscriptions(id,owner_id,name,inputs,target,token_hash,sealed_token,created_at,updated_at,base_node_count,base_generated_at,template_recipe_id,template_version,script_recipe_id,script_version,template_params,script_params) VALUES(v_id,actor.id,rowdata->>'name',rowdata->>'inputs',rowdata->>'target',rowdata->>'token_hash',rowdata->>'sealed_token',rowdata->>'created_at',rowdata->>'updated_at',(rowdata->>'base_node_count')::INTEGER,rowdata->>'base_generated_at',rowdata->>'template_recipe_id',(rowdata->>'template_version')::BIGINT,rowdata->>'script_recipe_id',(rowdata->>'script_version')::BIGINT,rowdata->>'template_params',rowdata->>'script_params');
  IF k.id IS NOT NULL THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{subscriptions,existing_ids}',COALESCE(resource_policy::JSONB->'subscriptions'->'existing_ids','[]'::JSONB)||jsonb_build_array(v_id))::TEXT WHERE id=k.id;END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  v_action:='created';
 WHEN 'subscription_update' THEN
  UPDATE subscriptions SET name=input->>'name',inputs=(input->'inputs')::TEXT,target=input->>'target',template_recipe_id=input->'template'->>'recipe_id',template_version=(input->'template'->>'version')::BIGINT,script_recipe_id=input->'script'->>'recipe_id',script_version=(input->'script'->>'version')::BIGINT,template_params=NULLIF(input->'template'->'params','null'::JSONB)::TEXT,script_params=NULLIF(input->'script'->'params','null'::JSONB)::TEXT,base_node_count=(p_input->'summary'->>'nodeCount')::INTEGER,base_generated_at=p_input->'summary'->>'generatedAt',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:=CASE WHEN r->>'resource_kind'='subscription_restore' THEN 'restored' ELSE 'updated' END;
  IF r IS NOT NULL THEN
   IF r->>'resource_kind' IS DISTINCT FROM 'subscription_restore' OR r->>'resource_id' IS DISTINCT FROM v_id THEN RAISE EXCEPTION 'revision_conflict';END IF;
   INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','subscription_restore',v_id,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  END IF;
 WHEN 'subscription_remove' THEN
  DELETE FROM subscriptions WHERE id=v_id;
  UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{subscriptions,existing_ids}',COALESCE((SELECT jsonb_agg(value) FROM jsonb_array_elements(resource_policy::JSONB->'subscriptions'->'existing_ids') WHERE value<>to_jsonb(v_id)),'[]'::JSONB))::TEXT WHERE member_id=actor.id AND resource_policy::JSONB->'subscriptions'->'existing_ids' ? v_id;v_action:='deleted';
 WHEN 'subscription_record' THEN UPDATE subscriptions SET record=p_input->>'record',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='record_updated';
 WHEN 'subscription_status' THEN UPDATE subscriptions SET status=p_input->>'status',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='status_changed';
 WHEN 'subscription_rotate' THEN UPDATE subscriptions SET token_hash=p_input->>'hash',sealed_token=p_input->>'sealed',revision=revision+1,updated_at=v_time WHERE id=v_id;v_action:='link_rotated';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(p_input->'history','[]'::JSONB)) LOOP
  IF item->>'subscription_id' IS DISTINCT FROM v_id OR item->>'owner_id' IS DISTINCT FROM actor.id THEN RAISE EXCEPTION 'revision_conflict';END IF;
  IF item->>'action'<>'baseline' OR NOT EXISTS(SELECT 1 FROM subscription_history WHERE subscription_id=v_id) THEN
   INSERT INTO subscription_history(id,subscription_id,owner_id,actor_id,action,revision,created_at,node_count,spec_ciphertext,restored_from,output_ciphertext,node_changes) VALUES(item->>'id',v_id,actor.id,item->>'actor_id',item->>'action',(item->>'revision')::INTEGER,item->>'created_at',(item->>'node_count')::INTEGER,item->>'spec_ciphertext',item->>'restored_from',item->>'output_ciphertext',item->>'node_changes');
  END IF;
 END LOOP;
 IF p_action IN('subscription_create','subscription_update') AND stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'subscription.'||v_action,v_id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN('revision_conflict','usage_content_limit') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION subscription_generation_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;cfg usage_policy%ROWTYPE;old subscription_generation_state%ROWTYPE;candidate RECORD;item JSONB;v_result JSONB:=p_input->'result';checks JSONB:=p_input->'checks';result JSONB:='[]';v_token TEXT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_day INTEGER:=floor(extract(epoch FROM clock_timestamp())/86400);v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_limit INTEGER;v_insert BOOLEAN;
BEGIN
 IF p_action='generation_read' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'subscriptions:read','subscriptions',p_input->>'id');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=p_input->>'id' AND owner_id=actor.id AND revision=(p_input->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.sequence DESC),'[]'::JSONB) INTO result FROM(SELECT sequence,configuration_revision,status,node_count,node_changes,error_code,created_at FROM subscription_generations WHERE subscription_id=p_input->>'id' AND sequence<COALESCE(NULLIF(p_input->>'cursor','')::BIGINT,9007199254740991) ORDER BY sequence DESC LIMIT 51)t;
  RETURN jsonb_build_object('data',jsonb_build_object('items',result,'state',(SELECT jsonb_build_object('status',status,'checked_revision',checked_revision,'checked_at',checked_at,'last_success_at',last_success_at,'lease_until',lease_until,'lease_revision',lease_revision,'requested_at',requested_at,'requested_revision',requested_revision) FROM subscription_generation_state WHERE subscription_id=p_input->>'id')));
 END IF;
 IF p_action='generation_initialize' THEN
  INSERT INTO subscription_generation_state(subscription_id) SELECT s.id FROM subscriptions s JOIN members m ON m.id=s.owner_id WHERE s.status='active' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM subscription_generation_state g WHERE g.subscription_id=s.id) ORDER BY s.id LIMIT 100 ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='generation_claim' THEN
  v_limit:=(p_input->>'limit')::INTEGER;IF v_limit NOT BETWEEN 1 AND 5 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;
  FOR candidate IN SELECT s.id,s.owner_id,s.revision,m.role FROM subscription_generation_state g JOIN subscriptions s ON s.id=g.subscription_id JOIN members m ON m.id=s.owner_id WHERE g.due_at<=v_now AND g.lease_until<=v_now AND s.status='active' AND m.status='active' AND (p_input->>'requested_id' IS NULL OR (s.id=p_input->>'requested_id' AND g.requested_at IS NOT NULL AND g.requested_revision=s.revision)) ORDER BY g.due_at,s.id LIMIT v_limit FOR UPDATE OF g LOOP
   IF (SELECT count(*) FROM subscription_generation_state WHERE lease_until>v_now)>=cfg.concurrent_builds OR COALESCE((SELECT admitted FROM usage_daily WHERE day=v_day AND metric='builds'),0)>=cfg.daily_builds THEN EXIT;END IF;
   v_token:=gen_random_uuid()::TEXT;
   UPDATE subscription_generation_state SET lease_token=v_token,lease_revision=candidate.revision,lease_until=v_now+120 WHERE subscription_id=candidate.id;
   INSERT INTO usage_daily(day,metric,admitted) VALUES(v_day,'builds',1) ON CONFLICT(day,metric) DO UPDATE SET admitted=usage_daily.admitted+1;
   result:=result||jsonb_build_array(jsonb_build_object('kind','subscription_generation','id',candidate.owner_id,'role',candidate.role,'subscription_id',candidate.id,'subscription_revision',candidate.revision,'lease_token',v_token));
  END LOOP;RETURN jsonb_build_object('data',result);
 ELSIF p_action='generation_discard' THEN
  UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);
 END IF;
 IF p_action='generation_finish' THEN SELECT * INTO cfg FROM usage_policy WHERE id=1 FOR UPDATE;END IF;
 SELECT * INTO actor FROM generation_actor_v1(p);
 IF NOT FOUND THEN
  IF p_action='generation_finish' THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  RETURN jsonb_build_object('error','revision_conflict');
 END IF;
 IF p_action='generation_snapshot' THEN SELECT to_jsonb(s) INTO result FROM subscriptions s WHERE id=p->>'subscription_id';RETURN jsonb_build_object('data',result);END IF;
 SELECT * INTO old FROM subscription_generation_state WHERE subscription_id=p->>'subscription_id' FOR UPDATE;
 IF p_action='generation_current' THEN RETURN jsonb_build_object('data',to_jsonb(old));END IF;
 IF p_action<>'generation_finish' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_result->>'status'='succeeded' THEN
  IF checks IS NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'managed') LOOP
   IF NOT managed_source_current_v1(p,item) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(checks->'sources') LOOP
   IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,NULL) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(checks->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id) FOR SHARE) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=p->>'subscription_id' AND ((s.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.template_recipe_id AND r.owner_id=s.owner_id AND v.version=s.template_version)) OR (s.script_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=s.script_recipe_id AND r.owner_id=s.owner_id AND v.version=s.script_version)))) THEN UPDATE subscription_generation_state SET lease_token=NULL,lease_revision=NULL,lease_until=0 WHERE subscription_id=p->>'subscription_id' AND lease_token=p->>'lease_token';RETURN jsonb_build_object('data',FALSE);END IF;
 END IF;
 v_insert:=old.requested_at IS NOT NULL OR old.checked_revision IS NULL OR old.status<>v_result->>'status' OR COALESCE(old.error_code,'')<>COALESCE(v_result->>'error_code','') OR (v_result->>'status'='succeeded' AND COALESCE(old.fingerprint,'')<>COALESCE(v_result->>'fingerprint',''));
 IF v_insert THEN
  INSERT INTO subscription_generations(subscription_id,configuration_revision,status,node_count,node_changes,error_code,created_at,task_id) VALUES(p->>'subscription_id',(p->>'subscription_revision')::INTEGER,v_result->>'status',(v_result->>'node_count')::INTEGER,NULLIF(v_result->'node_changes','null'::JSONB)::TEXT,v_result->>'error_code',v_time,p->>'lease_token');
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,error_code,task_id,resource_revision) VALUES(p->>'lease_token',actor.id,CASE WHEN old.requested_at IS NOT NULL THEN 'subscription.generation_' ELSE 'subscription.automatic_generation_' END||(v_result->>'status'),p->>'subscription_id',v_time,v_result->>'error_code',p->>'lease_token',(p->>'subscription_revision')::INTEGER);
  UPDATE subscription_generation_requests SET generation_sequence=(SELECT sequence FROM subscription_generations WHERE task_id=p->>'lease_token') WHERE subscription_id=p->>'subscription_id' AND configuration_revision=(p->>'subscription_revision')::INTEGER AND generation_sequence IS NULL;
 END IF;
 UPDATE subscription_generation_state SET checked_revision=(p->>'subscription_revision')::INTEGER,checked_at=v_time,status=v_result->>'status',error_code=v_result->>'error_code',node_count=(v_result->>'node_count')::INTEGER,fingerprint=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'fingerprint' ELSE fingerprint END,output_ciphertext=CASE WHEN v_result->>'status'='succeeded' THEN v_result->>'output_ciphertext' ELSE output_ciphertext END,last_success_at=CASE WHEN v_result->>'status'='succeeded' THEN v_time ELSE last_success_at END,due_at=CASE WHEN v_result->>'error_code'='usage_budget_exceeded' THEN (v_day+1)*86400 ELSE v_now+300 END,lease_token=NULL,lease_revision=NULL,lease_until=0,requested_at=NULL,requested_revision=NULL WHERE subscription_id=p->>'subscription_id';
 IF v_result->>'status'='succeeded' AND COALESCE(octet_length(v_result->>'output_ciphertext'),0)>COALESCE(octet_length(old.output_ciphertext),0) AND stored_content_bytes_v1()>cfg.content_bytes THEN RAISE EXCEPTION 'usage_content_limit';END IF;
 RETURN jsonb_build_object('data',TRUE);
EXCEPTION WHEN raise_exception THEN IF SQLERRM='usage_content_limit' THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;

CREATE OR REPLACE FUNCTION recipe_preview_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;item JSONB;assets JSONB:='[]';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sources:read');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'managed') LOOP
  IF NOT managed_source_current_v1(p,item) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 IF p_input->>'id' IS NOT NULL THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->>'id','version',p_input->'version'));END IF;
 IF p_input->'script' IS NOT NULL AND p_input->'script'<>'null'::JSONB THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->'script'->>'recipe_id','version',p_input->'script'->'version'));END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(assets) LOOP
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'recipes:read','recipes',item->>'id')) OR NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=item->>'id' AND r.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF r,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;

CREATE OR REPLACE FUNCTION source_delivery_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_key TEXT;item JSONB;g source_limit_groups%ROWTYPE;v_now BIGINT:=(p_input->>'now')::BIGINT;v_revision INTEGER;
BEGIN
 IF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_input->'authorization' IS NOT NULL THEN
  PERFORM 1 FROM business_actor_v1(p_input->'authorization'->'principal',floor(extract(epoch FROM clock_timestamp()))::BIGINT,'subscriptions:links','subscriptions',p_input->'authorization'->>'subscription_id');
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM subscriptions WHERE id=p_input->'authorization'->>'subscription_id' AND owner_id=p_input->'authorization'->'principal'->>'id' AND revision=(p_input->'authorization'->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p->>'kind'='key' THEN v_key:=p->>'key_id';END IF;
 SELECT revision INTO v_revision FROM source_distribution_state WHERE id=1 FOR SHARE;
 IF jsonb_array_length(p_input->'sources')>jsonb_array_length(COALESCE(p_input->'managed','[]'::JSONB)) AND (v_revision IS DISTINCT FROM (p_input->'admission'->>'revision')::INTEGER OR EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'admission'->'groups') ORDER BY value->>'id' LOOP
  SELECT * INTO g FROM source_limit_groups WHERE id=item->>'id' FOR SHARE;
  IF NOT FOUND OR g.revision IS DISTINCT FROM (item->>'revision')::INTEGER OR g.owner_id IS DISTINCT FROM item->>'owner_id' OR (g.enabled=1) IS DISTINCT FROM (item->>'enabled')::BOOLEAN OR g.max_unique_ips IS DISTINCT FROM (item->>'max_unique_ips')::INTEGER OR g.window_seconds IS DISTINCT FROM (item->>'window_seconds')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 -- Validate all selected sources before recording any delivery facts.
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(p_input->'managed','[]'::JSONB)) guard_entry WHERE guard_entry.value->>'source_id'=item->>'id' AND guard_entry.value->>'source_revision'=item->>'revision') THEN
   IF NOT managed_source_current_v1(p,(SELECT value FROM jsonb_array_elements(p_input->'managed') WHERE value->>'source_id'=item->>'id')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   CONTINUE;
  END IF;
  PERFORM 1 FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.kind<>'managed' AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,v_key) AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'admission'->'groups') group_item WHERE group_item->>'id'=b.group_id)
   AND (p->>'kind'<>'subscription' OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id)) FOR SHARE OF s,b;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 INSERT INTO source_usage_summaries(source_id,member_id,first_distributed_at,last_distributed_at,distribution_count)
 SELECT value->>'id',actor.id,v_now,v_now,1 FROM jsonb_array_elements(p_input->'sources')
 ON CONFLICT(source_id,member_id) DO UPDATE SET first_distributed_at=LEAST(source_usage_summaries.first_distributed_at,excluded.first_distributed_at),last_distributed_at=GREATEST(source_usage_summaries.last_distributed_at,excluded.last_distributed_at),distribution_count=source_usage_summaries.distribution_count+1;
 IF p->>'kind'='subscription' THEN
  IF COALESCE(p->>'subscription_link_id','default')='default' THEN UPDATE subscriptions SET default_link_last_download_at=GREATEST(COALESCE(default_link_last_download_at,0),v_now) WHERE id=p->>'subscription_id';
  ELSE UPDATE subscription_links SET last_download_at=GREATEST(COALESCE(last_download_at,0),v_now) WHERE id=p->>'subscription_link_id' AND subscription_id=p->>'subscription_id';END IF;
 END IF;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
