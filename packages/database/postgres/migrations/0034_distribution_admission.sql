CREATE FUNCTION distribution_admit_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_key TEXT;item JSONB;candidate JSONB;groups JSONB;all_groups JSONB:='[]';seen TEXT[]:='{}';accepted JSONB:='[]';omitted JSONB:='[]';v_root TEXT;v_account TEXT;v_revision INTEGER;
 v_now BIGINT:=(p_input->>'now')::BIGINT;ip_key_value TEXT:=p_input->>'ip_key';enabled BOOLEAN;window_seconds INTEGER;max_ips INTEGER;admitted BOOLEAN;
BEGIN
 IF p->>'kind'='subscription' THEN SELECT * INTO actor FROM subscription_actor_v1(p);ELSE SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'sources:read');END IF;
 IF actor.id IS NULL THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p->>'kind'='key' THEN v_key:=p->>'key_id';END IF;
 IF jsonb_typeof(p_input->'candidates') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'candidates') NOT BETWEEN 1 AND 50 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT revision INTO v_revision FROM source_distribution_state WHERE id=1 FOR UPDATE;
 IF EXISTS(SELECT 1 FROM sources s LEFT JOIN source_limit_index i ON i.source_id=s.id WHERE s.kind IN('manual','subscription_url') AND (i.source_id IS NULL OR i.snapshot_id<>s.snapshot_id OR i.identity_version<>2)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 FOR candidate IN SELECT value FROM jsonb_array_elements(p_input->'candidates') LOOP
  SELECT b.group_id INTO v_root FROM sources s JOIN source_limit_bindings b ON b.source_id=s.id WHERE s.id=candidate->>'id' AND s.revision=(candidate->>'revision')::INTEGER AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,v_key)
   AND (p->>'kind'<>'subscription' OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id)) FOR SHARE OF s,b;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
  WITH RECURSIVE reachable(id) AS (SELECT v_root UNION SELECT b.group_id FROM reachable r JOIN source_limit_identities a ON a.group_id=r.id JOIN source_limit_identities b ON b.identity_key=a.identity_key)
  SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) INTO groups FROM (SELECT g.id,g.owner_id,g.enabled=1 AS enabled,g.max_unique_ips,g.window_seconds,g.revision FROM reachable r JOIN source_limit_groups g ON g.id=r.id ORDER BY g.id LIMIT 201)t;
  IF groups IS NULL OR jsonb_array_length(groups)>200 THEN RAISE EXCEPTION 'storage_unavailable';END IF;
  v_account:=groups->0->>'id';
  IF NOT v_account=ANY(seen) THEN
   PERFORM 1 FROM source_limit_groups g WHERE g.id IN(SELECT value->>'id' FROM jsonb_array_elements(groups)) ORDER BY g.id FOR UPDATE;
   seen:=array_append(seen,v_account);all_groups:=all_groups||groups;
   SELECT bool_or((g->>'enabled')::BOOLEAN),COALESCE(min((g->>'max_unique_ips')::INTEGER) FILTER(WHERE (g->>'enabled')::BOOLEAN),min((g->>'max_unique_ips')::INTEGER)),max((g->>'window_seconds')::INTEGER) INTO enabled,max_ips,window_seconds FROM jsonb_array_elements(groups) g;
   DELETE FROM source_ip_issues WHERE group_id IN(SELECT value->>'id' FROM jsonb_array_elements(groups)) AND last_issued_at<=v_now-604800;
   IF ip_key_value IS NOT NULL THEN
    INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at) SELECT v_account,ip_key_value,v_now WHERE NOT enabled OR (SELECT count(DISTINCT ip_key) FROM source_ip_issues WHERE group_id IN(SELECT value->>'id' FROM jsonb_array_elements(groups)) AND last_issued_at>v_now-window_seconds)<max_ips OR EXISTS(SELECT 1 FROM source_ip_issues WHERE group_id IN(SELECT value->>'id' FROM jsonb_array_elements(groups)) AND ip_key=ip_key_value AND last_issued_at>v_now-window_seconds)
    ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=GREATEST(source_ip_issues.last_issued_at,excluded.last_issued_at);
   END IF;
  END IF;
  SELECT bool_or((g->>'enabled')::BOOLEAN) INTO enabled FROM jsonb_array_elements(groups) g;
  admitted:=NOT enabled OR EXISTS(SELECT 1 FROM source_ip_issues WHERE group_id=v_account AND ip_key=ip_key_value AND last_issued_at>=v_now);
  IF admitted THEN accepted:=accepted||jsonb_build_array(candidate->>'id');ELSE omitted:=omitted||jsonb_build_array(jsonb_build_object('source_id',candidate->>'id','reason',CASE WHEN ip_key_value IS NULL THEN 'ip_unavailable' ELSE 'ip_limit' END));END IF;
 END LOOP;
 RETURN jsonb_build_object('data',jsonb_build_object('accepted_ids',accepted,'omitted',omitted,'guard',jsonb_build_object('revision',v_revision,'groups',all_groups)));
EXCEPTION WHEN raise_exception THEN IF SQLERRM IN('revision_conflict','storage_unavailable') THEN RETURN jsonb_build_object('error',SQLERRM);END IF;RAISE;
END $fn$;
REVOKE ALL ON FUNCTION distribution_admit_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION distribution_admit_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION distribution_admit_v1(JSONB) TO service_role;END IF;
END $roles$;
