-- Owner policy management only; download admission is a separate business operation.
CREATE FUNCTION source_distribution_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; actor members%ROWTYPE; g source_limit_groups%ROWTYPE; other source_limit_groups%ROWTYPE;
 expected JSONB; policy JSONB:=p_input->'policy'; v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
 v_scope TEXT; v_sources JSONB; v_graph JSONB; v_effective JSONB; v_count BIGINT; result JSONB;
BEGIN
 IF p_action NOT IN('distribution_group','distribution_status','distribution_assert','distribution_set','distribution_merge','distribution_graph') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 v_scope:=CASE WHEN p_action IN('distribution_set','distribution_merge') THEN 'sources:policy' ELSE CASE WHEN p_input->>'read_scope'='sources:share' THEN 'sources:share' ELSE 'sources:read' END END;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,v_scope);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='distribution_graph' THEN
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_input->'roots') root WHERE NOT EXISTS(SELECT 1 FROM source_limit_groups lg WHERE lg.id=root AND lg.owner_id=actor.id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF p->>'kind'='key' AND EXISTS(SELECT 1 FROM source_limit_bindings b WHERE p_input->'roots' ? b.group_id AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  WITH RECURSIVE reachable(root,id) AS (
   SELECT value,value FROM jsonb_array_elements_text(p_input->'roots') UNION SELECT r.root,b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key
  ) SELECT COALESCE(jsonb_agg(to_jsonb(item)),'[]'::JSONB) INTO result FROM (SELECT r.root,lg.id,lg.owner_id,lg.enabled=1 AS enabled,lg.max_unique_ips,lg.window_seconds,lg.revision FROM reachable r JOIN source_limit_groups lg ON lg.id=r.id ORDER BY r.root,lg.id LIMIT 10001) item;
  IF jsonb_array_length(result)>10000 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('rows',result,'revision',(SELECT revision FROM source_distribution_state WHERE id=1),'ready',NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2))));
 END IF;
 IF p_action='distribution_group' THEN
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,v_scope,'sources',p_input->>'source_id')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT lg.* INTO g FROM source_limit_groups lg JOIN source_limit_bindings b ON b.group_id=lg.id JOIN sources s ON s.id=b.source_id WHERE b.source_id=p_input->>'source_id' AND s.owner_id=actor.id AND s.deleted_at IS NULL;
  RETURN jsonb_build_object('data',CASE WHEN g.id IS NULL THEN NULL ELSE to_jsonb(g)||jsonb_build_object('enabled',g.enabled=1) END);
 END IF;
 -- Deterministic group locking; current bindings and Key grants are checked in this transaction.
 PERFORM 1 FROM source_limit_groups WHERE id IN(p_input->'group'->>'id',p_input->'target'->>'id') ORDER BY id FOR UPDATE;
 SELECT * INTO g FROM source_limit_groups WHERE id=p_input->'group'->>'id' AND owner_id=actor.id;
 IF g.id IS NULL OR g.revision IS DISTINCT FROM (p_input->'group'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='distribution_merge' THEN
  SELECT * INTO other FROM source_limit_groups WHERE id=p_input->'target'->>'id' AND owner_id=actor.id;
  IF other.id IS NULL OR other.revision IS DISTINCT FROM (p_input->'target'->>'revision')::INTEGER THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF p->>'kind'='key' AND EXISTS(SELECT 1 FROM source_limit_bindings b WHERE b.group_id IN(g.id,other.id) AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? b.source_id)) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='distribution_assert' THEN RETURN jsonb_build_object('data',NULL);END IF;
 IF p_action='distribution_status' THEN
  WITH RECURSIVE reachable(id) AS (
   SELECT g.id UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key
  ) SELECT jsonb_agg(to_jsonb(row)) INTO v_graph FROM (SELECT lg.* FROM reachable r JOIN source_limit_groups lg ON lg.id=r.id ORDER BY lg.id LIMIT 201) row;
  IF jsonb_array_length(v_graph)>200 THEN RETURN jsonb_build_object('error','storage_unavailable');END IF;
  -- A proposed policy is observational and never persists an IP or policy change.
  IF policy IS NOT NULL AND policy<>'null'::JSONB THEN
   SELECT jsonb_agg(CASE WHEN e->>'id'=g.id THEN e||jsonb_build_object('enabled',CASE WHEN (policy->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,'max_unique_ips',policy->'max_unique_ips','window_seconds',policy->'window_seconds') ELSE e END) INTO v_graph FROM jsonb_array_elements(v_graph) e;
  END IF;
  SELECT jsonb_build_object('enabled',bool_or((e->>'enabled')::INTEGER=1),'max_unique_ips',COALESCE(min((e->>'max_unique_ips')::INTEGER) FILTER(WHERE (e->>'enabled')::INTEGER=1),min((e->>'max_unique_ips')::INTEGER)),'window_seconds',max((e->>'window_seconds')::INTEGER)) INTO v_effective FROM jsonb_array_elements(v_graph) e;
  SELECT COUNT(DISTINCT ip_key) INTO v_count FROM source_ip_issues WHERE group_id IN(SELECT e->>'id' FROM jsonb_array_elements(v_graph) e) AND last_issued_at>v_now-(v_effective->>'window_seconds')::INTEGER;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY s.id),'[]'::JSONB) INTO v_sources FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE b.group_id=g.id;
  result:=(to_jsonb(g)-'owner_id')||jsonb_build_object('enabled',g.enabled=1)||COALESCE(NULLIF(policy,'null'::JSONB),'{}'::JSONB)||jsonb_build_object('sources',v_sources,'effective_policy',v_effective,'active_ip_count',v_count,'index_ready',NOT EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2)));
  RETURN jsonb_build_object('data',result);
 ELSIF p_action='distribution_set' THEN
  UPDATE source_limit_groups SET enabled=CASE WHEN (policy->>'enabled')::BOOLEAN THEN 1 ELSE 0 END,max_unique_ips=(policy->>'max_unique_ips')::INTEGER,window_seconds=(policy->>'window_seconds')::INTEGER,revision=revision+1 WHERE id=g.id;
 ELSE
  IF g.id=other.id THEN RETURN jsonb_build_object('data',NULL);END IF;
  INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT other.id,ip_key,last_issued_at FROM source_ip_issues WHERE group_id=g.id ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=GREATEST(source_ip_issues.last_issued_at,excluded.last_issued_at);
  UPDATE source_limit_bindings SET group_id=other.id WHERE group_id=g.id;
  UPDATE source_limit_identities SET group_id=other.id WHERE group_id=g.id;
  UPDATE source_limit_groups SET enabled=GREATEST(g.enabled,other.enabled),max_unique_ips=CASE WHEN g.enabled=1 AND other.enabled=1 THEN LEAST(g.max_unique_ips,other.max_unique_ips) WHEN g.enabled=1 THEN g.max_unique_ips ELSE other.max_unique_ips END,window_seconds=GREATEST(g.window_seconds,other.window_seconds),revision=revision+1 WHERE id=other.id;
  DELETE FROM source_ip_issues WHERE group_id=g.id;
  DELETE FROM source_limit_groups WHERE id=g.id;
  UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN p_action='distribution_set' THEN 'source.distribution_updated' ELSE 'source.distribution_merged' END,COALESCE(other.id,g.id),to_char(to_timestamp(v_now) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION source_distribution_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_distribution_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_distribution_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
