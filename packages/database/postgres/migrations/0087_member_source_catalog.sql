CREATE OR REPLACE FUNCTION source_read_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT
SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_key TEXT;owned_write BOOLEAN:=FALSE;
 member_catalog BOOLEAN := p->>'kind' IN ('session','key') AND COALESCE((p_input->>'member_catalog')::BOOLEAN,FALSE);
BEGIN
 IF p_action NOT IN('sources_list','source_snapshot') THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 -- The catalog and built-in redacted preview follow current member access.
 -- Only the current active snapshot can be used by the preview.
 IF member_catalog THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 ELSIF p->>'kind'='subscription_generation' THEN SELECT * INTO actor FROM generation_actor_v1(p);ELSIF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE
 SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');
 IF NOT FOUND AND COALESCE((p_input->>'allow_owned_write')::BOOLEAN,FALSE) THEN
  SELECT * INTO actor FROM source_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:write');
  owned_write:=TRUE;
 END IF;
 END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' AND NOT member_catalog THEN v_key:=p->>'key_id';END IF;
 IF p_action='source_snapshot' THEN
  SELECT jsonb_build_object('id',n.id,'sealed_nodes',n.sealed_nodes,'safe_nodes',n.safe_nodes::TEXT) INTO result
  FROM source_snapshots n JOIN sources s ON s.id=n.source_id
  WHERE s.id=p_input->>'source_id' AND n.id=p_input->>'snapshot_id'
    AND (NOT member_catalog OR (n.id=s.snapshot_id AND s.status='active' AND NOT s.distribution_paused)) AND (CASE WHEN p->>'kind' IN('subscription','subscription_generation') THEN source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND sub.owner_id=actor.id AND j->>'source_id'=s.id) WHEN p->>'kind'='source_refresh' THEN s.id=p->'authority'->>'source_id' AND s.owner_id=actor.id WHEN owned_write THEN s.owner_id=actor.id AND source_visible_v1(s,actor.id,NULL) AND EXISTS(SELECT 1 FROM api_keys k WHERE k.id=v_key AND k.member_id=actor.id AND k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) ELSE source_visible_v1(s,actor.id,v_key) END);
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

CREATE OR REPLACE FUNCTION member_directory_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;
BEGIN
 IF p_action<>'public_members' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'authenticated');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 WITH page AS MATERIALIZED(
  SELECT m.id,m.display_name,m.bio,m.role,m.avatar_hash FROM members m WHERE m.status='active' AND m.id>COALESCE(p_input->>'cursor','')
   AND (p_input->>'id' IS NULL OR m.id=p_input->>'id')
   AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id' AND (actor.role<>'member' OR g.status='active')))
   ORDER BY m.id LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(m)||jsonb_build_object(
   'groups',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id),'[]'::JSONB) FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id AND g.status='active' WHERE gm.member_id=m.id),
   'visible_share_count',(SELECT count(*) FROM sources s WHERE s.owner_id=m.id AND s.visibility<>'private' AND s.status='active' AND (s.kind='managed' OR EXISTS(SELECT 1 FROM source_snapshots n WHERE n.id=s.snapshot_id AND n.source_id=s.id)) AND source_visible_v1(s,actor.id,NULL))
 ) ORDER BY m.id),'[]'::JSONB) INTO result FROM page m;
 RETURN jsonb_build_object('data',result);
END $fn$;

-- Member profile avatars share the directory visibility rules. Administrative operations retain their existing checks.
CREATE OR REPLACE FUNCTION member_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s'
AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;target members%ROWTYPE;result JSONB;v_id TEXT:=p_input->>'id';v_role TEXT:=p_input->>'role';v_status TEXT:=p_input->>'status';
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action IN('managed_members','managed_member','member_access','member_update') THEN 'members:manage' WHEN p_action='member_profile' THEN 'profile:write' WHEN p_action='member_avatar' THEN 'authenticated' END,CASE WHEN p_action IN('managed_member','member_access','member_update') THEN 'members' END,v_id);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action IN('managed_members','managed_member','member_access','member_update') AND actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action='managed_members' AND p->>'kind'='key' AND p_input->>'group_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM api_keys k,jsonb_array_elements_text(k.resource_policy::JSONB->'groups'->'existing_ids') ids WHERE k.token_hash=p->>'hash' AND ids=p_input->>'group_id') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 CASE p_action
 WHEN 'managed_members' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::JSONB) INTO result FROM (
   SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at FROM members m
   WHERE (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k,jsonb_array_elements_text(k.resource_policy::JSONB->'members'->'existing_ids') ids WHERE k.token_hash=p->>'hash' AND ids=m.id)) AND m.id>COALESCE(p_input->>'cursor','') AND (p_input->>'q' IS NULL OR strpos(lower(m.display_name COLLATE "C"),lower((p_input->>'q') COLLATE "C"))>0)
   AND (p_input->>'role' IS NULL OR m.role=p_input->>'role') AND (p_input->>'status' IS NULL OR m.status=p_input->>'status')
   AND (p_input->>'group_id' IS NULL OR EXISTS(SELECT 1 FROM member_group_members gm JOIN member_groups g ON g.id=gm.group_id WHERE gm.member_id=m.id AND g.id=p_input->>'group_id')) ORDER BY m.id LIMIT 51
  ) t;
 WHEN 'managed_member' THEN
  SELECT to_jsonb(t) INTO result FROM (SELECT m.id,m.display_name,m.bio,m.role,m.normalized_email AS email,m.status,m.revision,m.created_at,
   (SELECT count(*) FROM sessions s JOIN auth_policy a ON a.id=1 LEFT JOIN password_credentials c ON c.member_id=s.member_id WHERE s.member_id=m.id AND m.status='active' AND s.revoked_at IS NULL AND s.expires_at>v_now AND ((s.method='github' AND a.github_enabled=1 AND s.policy_epoch=a.github_epoch) OR (s.method='password' AND a.password_enabled=1 AND s.policy_epoch=a.password_epoch AND s.credential_version=c.version))) AS active_sessions,
   (SELECT count(*) FROM api_keys k WHERE k.member_id=m.id AND m.status='active' AND k.revoked_at IS NULL AND k.expires_at>v_now) AS active_keys,
   (m.role='owner' AND m.status='active' AND (SELECT count(*) FROM members WHERE role='owner' AND status='active')=1) AS last_active_owner
   FROM members m WHERE m.id=v_id) t;
 WHEN 'member_access' THEN SELECT jsonb_build_object('role',role,'status',status) INTO result FROM members WHERE id=v_id;
 WHEN 'member_update' THEN
  IF v_role NOT IN('owner','admin','member') OR v_status NOT IN('active','suspended') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  SELECT * INTO target FROM members WHERE id=v_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF target.status='pending_verification' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  IF actor.role<>'owner' AND (target.role<>'member' OR v_role<>'member') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF target.revision IS DISTINCT FROM (p_input->>'revision')::INTEGER OR (target.role='owner' AND target.status='active' AND NOT(v_role='owner' AND v_status='active') AND (SELECT count(*) FROM members WHERE role='owner' AND status='active')<=1) THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  UPDATE members SET role=v_role,status=v_status,revision=revision+1 WHERE id=v_id;
  IF v_status='suspended' THEN UPDATE sessions SET revoked_at=v_now WHERE member_id=v_id AND revoked_at IS NULL;UPDATE api_keys SET revoked_at=v_now WHERE member_id=v_id AND revoked_at IS NULL; END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'member.access_updated',v_id,p_input->>'created_at',p_request_id);
 WHEN 'member_profile' THEN
  IF p_input->>'name' IS NULL OR length(btrim(p_input->>'name')) NOT BETWEEN 1 AND 80 OR length(COALESCE(p_input->>'bio',''))>280 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE members SET display_name=p_input->>'name',bio=COALESCE(p_input->>'bio',bio),revision=revision+1 WHERE id=actor.id;
  IF p_input ? 'avatar' THEN
   DELETE FROM member_avatars WHERE member_id=actor.id;
   IF jsonb_typeof(p_input->'avatar')='null' THEN UPDATE members SET avatar_hash=NULL WHERE id=actor.id;
   ELSE
    INSERT INTO member_avatars(member_id,hash,png) VALUES(actor.id,p_input->'avatar'->>'hash',p_input->'avatar'->>'png');
    UPDATE members SET avatar_hash=p_input->'avatar'->>'hash' WHERE id=actor.id;
   END IF;
  END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'member.profile_updated',actor.id,p_input->>'created_at',p_request_id);
 WHEN 'member_avatar' THEN
  SELECT jsonb_build_object('png',a.png) INTO result FROM member_avatars a JOIN members m ON m.id=a.member_id WHERE m.id=v_id AND m.status='active' AND m.avatar_hash=a.hash AND a.hash=p_input->>'hash';
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;

-- Live node eligibility is common to preview and distribution. Only a built-in preview
-- may request the member's source access independently of the old Key grants.
CREATE FUNCTION managed_source_current_v1(p JSONB,g JSONB,p_now BIGINT,p_member_preview BOOLEAN) RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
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
 AND m.revision=(j->>'machine_revision')::BIGINT AND m.desired_revision=(j->>'desired_revision')::BIGINT AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id)
 AND m.last_received_at>=v_low AND m.last_received_at<=v_high AND m.heartbeat::JSONB->>'core_state'='running' AND (m.heartbeat::JSONB->>'applied_revision')::BIGINT=m.desired_revision));
END $fn$;
REVOKE ALL ON FUNCTION managed_source_current_v1(JSONB,JSONB,BIGINT,BOOLEAN) FROM PUBLIC;
DO $roles$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION managed_source_current_v1(JSONB,JSONB,BIGINT,BOOLEAN) FROM %I',role_name);
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
  GRANT EXECUTE ON FUNCTION managed_source_current_v1(JSONB,JSONB,BIGINT,BOOLEAN) TO service_role;
 END IF;
END $roles$;
CREATE OR REPLACE FUNCTION managed_source_current_v1(p JSONB,g JSONB,p_now BIGINT DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT managed_source_current_v1(p,g,p_now,FALSE)
$fn$;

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
 SELECT n.id AS node_id,n.name,n.machine_id,m.revision AS machine_revision,m.desired_revision,v.revision,v.config_ciphertext,(SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids
 FROM source_managed_nodes b JOIN node_instances n ON n.id=b.node_id JOIN machine_runtime m ON m.id=n.machine_id JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE b.source_id=s.id AND m.owner_id=s.owner_id AND m.enrollment_state='paired' AND n.archived_at IS NULL AND n.paused=0 AND EXISTS(SELECT 1 FROM node_version_members WHERE node_id=n.id AND revision=v.revision AND member_id=actor.id) ORDER BY n.id LIMIT 101)row;
 IF jsonb_array_length(result)>100 THEN RETURN jsonb_build_object('error','node_configuration_unavailable');END IF;
 RETURN jsonb_build_object('data',jsonb_build_object('source',jsonb_build_object('id',s.id,'revision',s.revision),'nodes',result));
END $fn$;

CREATE OR REPLACE FUNCTION recipe_preview_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;item JSONB;assets JSONB:='[]';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 member_preview BOOLEAN:=p_input->>'id' IS NULL AND p_input->>'version' IS NULL AND p_input->>'script' IS NULL;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN member_preview THEN 'authenticated' ELSE 'sources:read' END);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'managed') LOOP
  IF NOT managed_source_current_v1(p,item,NULL,member_preview) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 IF p_input->>'id' IS NOT NULL THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->>'id','version',p_input->'version'));END IF;
 IF p_input->'script' IS NOT NULL AND p_input->'script'<>'null'::JSONB THEN assets:=assets||jsonb_build_array(jsonb_build_object('id',p_input->'script'->>'recipe_id','version',p_input->'script'->'version'));END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(assets) LOOP
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'recipes:read','recipes',item->>'id')) OR NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=item->>'id' AND r.owner_id=actor.id AND v.version=(item->>'version')::BIGINT FOR SHARE OF r,v) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
  IF NOT EXISTS(SELECT 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' AND NOT member_preview THEN p->>'key_id' END) AND (s.kind<>'managed' OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'managed') g WHERE g->>'source_id'=s.id AND (g->>'source_revision')::BIGINT=s.revision)) FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END LOOP;
 RETURN jsonb_build_object('data',NULL);
END $fn$;
