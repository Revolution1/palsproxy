-- Owner-only usage observations. No subscription names or IP keys leave this boundary.
CREATE FUNCTION source_usage_members_v1(p_id TEXT) RETURNS SETOF JSONB LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 WITH refs AS (
 SELECT sub.owner_id AS member_id,count(*) FILTER(WHERE sub.status='active') AS active_subscriptions,count(*) FILTER(WHERE sub.status='paused') AS paused_subscriptions FROM subscriptions sub WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=p_id) GROUP BY sub.owner_id
 ),recipients AS (SELECT member_id FROM refs UNION SELECT member_id FROM source_usage_summaries WHERE source_id=p_id),paths AS (
 SELECT m.id AS member_id,m.display_name,m.status AS member_status,COALESCE(r.active_subscriptions,0) AS active_subscriptions,COALESCE(r.paused_subscriptions,0) AS paused_subscriptions,u.first_distributed_at,u.last_distributed_at,COALESCE(u.distribution_count,0) AS distribution_count,m.id=s.owner_id AS is_owner,COALESCE(s.sharing->'excluded_member_ids' ? m.id,FALSE) AS excluded,s.status,s.distribution_paused,s.visibility,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.id),'[]'::JSONB) FROM source_group_grants sg JOIN member_group_members gm ON gm.group_id=sg.group_id AND gm.member_id=sg.member_id JOIN member_groups g ON g.id=sg.group_id WHERE sg.source_id=s.id AND sg.member_id=m.id AND g.status='active') AS groups
 FROM recipients x JOIN members m ON m.id=x.member_id CROSS JOIN sources s LEFT JOIN refs r ON r.member_id=m.id LEFT JOIN source_usage_summaries u ON u.source_id=s.id AND u.member_id=m.id WHERE s.id=p_id
 ),annotated AS (
 SELECT p.*,CASE WHEN member_status<>'active' THEN 'member_inactive' WHEN status<>'active' THEN 'source_archived' WHEN distribution_paused THEN 'distribution_paused' WHEN is_owner THEN 'available' WHEN excluded THEN 'excluded' WHEN visibility='private' THEN 'private' WHEN visibility='circle' OR (visibility='groups' AND jsonb_array_length(groups)>0) THEN 'available' ELSE 'group_not_approved' END AS reason FROM paths p
 ) SELECT jsonb_build_object('member_id',member_id,'display_name',display_name,'active_subscriptions',active_subscriptions,'paused_subscriptions',paused_subscriptions,'first_distributed_at',first_distributed_at,'last_distributed_at',last_distributed_at,'distribution_count',distribution_count,'is_excluded',excluded AND NOT is_owner,'access_reason',reason,'current_access',CASE WHEN reason='available' THEN 'available' ELSE 'unavailable' END,
 'authorization',CASE WHEN member_status<>'active' THEN jsonb_build_object('kind','none') WHEN is_owner THEN jsonb_build_object('kind','owner') WHEN excluded THEN jsonb_build_object('kind','none') WHEN visibility='circle' THEN jsonb_build_object('kind','circle') WHEN visibility='groups' AND jsonb_array_length(groups)>0 THEN jsonb_build_object('kind','groups','groups',groups) ELSE jsonb_build_object('kind','none') END) FROM annotated;
$fn$;
CREATE FUNCTION source_usage_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;s sources%ROWTYPE;k api_keys%ROWTYPE;target JSONB;targets JSONB;members_json JSONB;summary JSONB;budget JSONB;graph JSONB;effective JSONB;items JSONB:='[]';page JSONB;v_group TEXT;v_count BIGINT;ready BOOLEAN;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action NOT IN('source_usage_list','source_usage_summaries') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'sharing:usage:read');IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id';END IF;
 targets:=CASE WHEN p_action='source_usage_list' THEN jsonb_build_array(jsonb_build_object('id',p_input->>'id')) ELSE p_input->'sources' END;
 IF jsonb_array_length(targets) NOT BETWEEN 1 AND 50 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 FOR target IN SELECT value FROM jsonb_array_elements(targets) LOOP
  SELECT * INTO s FROM sources WHERE id=target->>'id' AND owner_id=actor.id AND deleted_at IS NULL AND (p_action='source_usage_list' OR revision=(target->>'revision')::INTEGER) FOR SHARE;
  IF NOT FOUND OR (k.id IS NOT NULL AND NOT k.resource_policy::JSONB->'sources'->'existing_ids' ? s.id) THEN RETURN jsonb_build_object('error',CASE WHEN p_action='source_usage_list' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  IF s.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
  SELECT COALESCE(jsonb_agg(m),'[]'::JSONB) INTO members_json FROM source_usage_members_v1(s.id) m;
  SELECT jsonb_build_object('source_kind',s.kind,'source_revision',s.revision,'visibility',s.visibility,'source_status',s.status,'distribution_paused',s.distribution_paused,'node_count',(SELECT jsonb_array_length(safe_nodes) FROM source_snapshots WHERE id=s.snapshot_id AND source_id=s.id),'last_distributed_at',max((m->>'last_distributed_at')::BIGINT),'total_members',count(*),'bound_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0),'distributed_members',count(*) FILTER(WHERE (m->>'distribution_count')::BIGINT>0),'bound_never_distributed_members',count(*) FILTER(WHERE (m->>'active_subscriptions')::BIGINT+(m->>'paused_subscriptions')::BIGINT>0 AND (m->>'distribution_count')::BIGINT=0),'active_subscriptions',COALESCE(sum((m->>'active_subscriptions')::BIGINT),0),'paused_subscriptions',COALESCE(sum((m->>'paused_subscriptions')::BIGINT),0)) INTO summary FROM jsonb_array_elements(members_json) m;
  SELECT g.id INTO v_group FROM source_limit_bindings b JOIN source_limit_groups g ON g.id=b.group_id WHERE b.source_id=s.id AND g.owner_id=actor.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  WITH RECURSIVE reachable(id) AS(SELECT v_group UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key)
  SELECT jsonb_agg(to_jsonb(t)) INTO graph FROM(SELECT g.* FROM reachable r JOIN source_limit_groups g ON g.id=r.id ORDER BY g.id LIMIT 10001)t;
  IF jsonb_array_length(graph)>10000 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  SELECT jsonb_build_object('enabled',bool_or((g->>'enabled')::INTEGER=1),'max_unique_ips',COALESCE(min((g->>'max_unique_ips')::INTEGER) FILTER(WHERE (g->>'enabled')::INTEGER=1),min((g->>'max_unique_ips')::INTEGER)),'window_seconds',max((g->>'window_seconds')::INTEGER)) INTO effective FROM jsonb_array_elements(graph) g;
  SELECT count(DISTINCT ip_key) INTO v_count FROM source_ip_issues WHERE group_id IN(SELECT g->>'id' FROM jsonb_array_elements(graph) g) AND last_issued_at>v_now-(effective->>'window_seconds')::INTEGER;
  ready:=NOT EXISTS(SELECT 1 FROM sources src LEFT JOIN source_limit_index i ON i.source_id=src.id WHERE src.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>src.snapshot_id OR i.identity_version<>2));
  budget:=effective||jsonb_build_object('observed_at',v_now,'active_ip_count',v_count,'index_ready',ready,'capacity',CASE WHEN NOT ready THEN 'index_pending' WHEN NOT (effective->>'enabled')::BOOLEAN THEN 'unlimited' WHEN v_count>=(effective->>'max_unique_ips')::INTEGER THEN 'full' ELSE 'available' END,'window_start',v_now-(effective->>'window_seconds')::INTEGER);
  IF p_action='source_usage_list' THEN
   SELECT COALESCE(jsonb_agg(m ORDER BY m->>'member_id'),'[]'::JSONB) INTO page FROM(SELECT m FROM jsonb_array_elements(members_json) m WHERE m->>'member_id'>COALESCE(p_input->>'cursor','') ORDER BY m->>'member_id' LIMIT 51)t;
   RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'summary',summary,'budget',budget,'items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN page->49->>'member_id' END));
  END IF;
  items:=items||jsonb_build_array(jsonb_build_object('source_id',s.id,'summary',summary,'budget',budget));
 END LOOP;
 RETURN jsonb_build_object('data',jsonb_build_object('observed_at',v_now,'items',items));
END $fn$;
REVOKE ALL ON FUNCTION source_usage_members_v1(TEXT),source_usage_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_usage_members_v1(TEXT),source_usage_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_usage_members_v1(TEXT),source_usage_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;
