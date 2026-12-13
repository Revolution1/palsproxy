ALTER TABLE sources ADD COLUMN purposes JSONB NOT NULL DEFAULT '[]'::JSONB
  CHECK(jsonb_typeof(purposes)='array' AND jsonb_array_length(purposes)<=16);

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
  ) SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'owner_id',s.owner_id,'owner_name',s.display_name,'name',s.name,'kind',s.kind,'purposes',s.purposes,'sharing',s.sharing,'record',CASE WHEN s.kind='managed' THEN (SELECT machine.record::JSONB FROM machine_managed_sources link JOIN machines machine ON machine.id=link.machine_id AND machine.owner_id=s.owner_id WHERE link.source_id=s.id) ELSE s.record END,'status',s.status,'revision',s.revision,'snapshot_id',s.snapshot_id,'created_at',s.created_at,'refresh_paused',s.refresh_paused,'distribution_paused',s.distribution_paused,'managed_machine_id',(SELECT machine_id FROM machine_managed_sources WHERE source_id=s.id),'remote',(SELECT jsonb_build_object('last_success_at',r.last_success_at,'usage',r.subscription_usage,'checked_at',r.checked_at,'last_error',r.last_error,'format',r.format,'input_format',r.input_format,'header_names',r.header_names,'sync',(SELECT jsonb_build_object('id',j.id,'state',j.state,'created_at',j.created_at,'started_at',j.started_at,'finished_at',j.finished_at,'error_code',j.error_code,'eligible_at',CASE WHEN j.state='queued' OR (j.state='running' AND j.lease_until<=extract(epoch FROM clock_timestamp())) THEN (SELECT CASE WHEN a.attempted_at+u.refresh_minutes*60>extract(epoch FROM clock_timestamp()) THEN a.attempted_at+u.refresh_minutes*60 ELSE NULL END FROM source_fetch_attempts a JOIN usage_policy u ON u.id=1 WHERE a.source_id=s.id) ELSE NULL END) FROM source_sync_jobs j WHERE j.source_id=s.id ORDER BY j.created_at DESC,j.ordinal DESC LIMIT 1)) || COALESCE((SELECT jsonb_build_object('refresh',jsonb_build_object('interval_seconds',CASE WHEN rs.status='disabled' THEN NULL ELSE rs.interval_seconds END,'status',rs.status,'authorization',CASE WHEN rs.delegate_key_id IS NULL THEN 'owner' ELSE 'key' END,'next_run_at',rs.next_run_at,'last_attempt_at',rs.last_attempt_at,'consecutive_failures',rs.consecutive_failures,'blocked_reason',rs.blocked_reason)) FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) FROM source_remote r WHERE r.source_id=s.id),'nodes',(SELECT COALESCE(jsonb_agg(node.value || CASE WHEN meta.node_id IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('metadata',(jsonb_build_object('region',meta.region,'tags',meta.tags) || CASE WHEN meta.blocked_hostnames='[]'::JSONB THEN '{}'::JSONB ELSE jsonb_build_object('blocked_hostnames',meta.blocked_hostnames) END)) END ORDER BY node.ordinality),'[]'::JSONB) FROM jsonb_array_elements(s.safe_nodes) WITH ORDINALITY node(value,ordinality) LEFT JOIN source_node_metadata meta ON meta.source_id=s.id AND meta.node_id=node.value->>'id')) || COALESCE((SELECT jsonb_build_object('governance',jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at)) FROM source_governance g WHERE g.source_id=s.id AND s.owner_id=actor.id),'{}'::JSONB) || CASE WHEN s.kind='managed' THEN jsonb_build_object('managed_ready', EXISTS(
    SELECT 1 FROM source_managed_nodes b JOIN node_instances ni ON ni.id=b.node_id JOIN machine_runtime mr ON mr.id=ni.machine_id
    JOIN node_config_versions cv ON cv.node_id=ni.id AND cv.sealed=1
      AND cv.revision=(SELECT MAX(revision) FROM node_config_versions WHERE node_id=ni.id AND sealed=1)
    JOIN node_version_members a ON a.node_id=ni.id AND a.revision=cv.revision AND a.member_id=actor.id
    WHERE b.source_id=s.id AND ni.archived_at IS NULL AND ni.paused=0 AND mr.owner_id=s.owner_id AND mr.enrollment_state='paired'
      AND mr.last_received_at BETWEEN to_char((statement_timestamp()-interval '90 seconds') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        AND to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      AND mr.heartbeat::JSONB->>'core_state'='running' AND (mr.heartbeat::JSONB->>'applied_revision')::BIGINT=mr.desired_revision
  )) ELSE '{}'::JSONB END ORDER BY s.id),'[]'::JSONB) INTO result FROM page s;
 END IF;
 RETURN jsonb_build_object('data',result);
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
  IF sharing_changed AND p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys WHERE id=p->>'key_id' AND scopes::JSONB ? 'sources:share') THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF sharing_changed THEN
   FOR g IN SELECT value FROM jsonb_array_elements(edit->'sharing'->'groups') LOOP
    IF NOT EXISTS(SELECT 1 FROM member_groups WHERE id=g->>'id' AND status='active' AND revision=(g->>'revision')::INTEGER) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(g->'member_ids') mid WHERE NOT EXISTS(SELECT 1 FROM member_group_members gm JOIN members m ON m.id=gm.member_id AND m.status='active' WHERE gm.group_id=g->>'id' AND gm.member_id=mid)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   END LOOP;
  END IF;
  UPDATE sources SET name=edit->>'name',purposes=COALESCE(edit->'purposes',purposes),visibility=edit->'sharing'->>'visibility',sharing=edit->'sharing',status=edit->>'status',record=CASE WHEN kind='managed' THEN record ELSE COALESCE(edit->'record',record) END,revision=revision+1 WHERE id=v_id;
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
