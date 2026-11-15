-- Internal to an authorized source write transaction. Not exposed by the RPC dispatcher.
CREATE FUNCTION source_identity_commit_v1(p_owner TEXT,p_source TEXT,p_snapshot TEXT,p_plan JSONB) RETURNS VOID
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE target_id TEXT; item JSONB; old_group source_limit_groups%ROWTYPE; current_plan JSONB;
BEGIN
 SELECT b.group_id INTO target_id FROM source_limit_bindings b JOIN sources s ON s.id=b.source_id AND s.owner_id=p_owner JOIN source_limit_groups g ON g.id=b.group_id AND g.owner_id=p_owner WHERE b.source_id=p_source FOR UPDATE OF b,s,g;
 IF target_id IS NULL OR target_id IS DISTINCT FROM p_plan->>'target' OR NOT EXISTS(SELECT 1 FROM source_snapshots WHERE id=p_snapshot AND source_id=p_source) THEN RAISE EXCEPTION 'revision_conflict';END IF;
 current_plan:=source_identity_plan_v1(p_owner,p_source,p_plan->'keys');
 IF current_plan->'mappings' IS DISTINCT FROM p_plan->'mappings' THEN RAISE EXCEPTION 'revision_conflict';END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_plan->'groups') LOOP
  SELECT * INTO old_group FROM source_limit_groups WHERE id=item->>'id' AND owner_id=p_owner AND revision=(item->>'revision')::INTEGER FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'revision_conflict';END IF;
 END LOOP;
 -- Existing groups must all appear in the checked plan; creation can add only its own new group.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(current_plan->'groups') g WHERE g->>'id'<>target_id AND NOT p_plan->'groups' @> jsonb_build_array(g)) THEN RAISE EXCEPTION 'revision_conflict';END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_plan->'groups') LOOP
  IF item->>'id'=target_id THEN CONTINUE;END IF;
  SELECT * INTO STRICT old_group FROM source_limit_groups WHERE id=item->>'id' AND owner_id=p_owner;
  INSERT INTO source_ip_issues(group_id,ip_key,last_issued_at)
   SELECT target_id,ip_key,last_issued_at FROM source_ip_issues WHERE group_id=old_group.id
   ON CONFLICT(group_id,ip_key) DO UPDATE SET last_issued_at=GREATEST(source_ip_issues.last_issued_at,excluded.last_issued_at);
  UPDATE source_limit_groups SET max_unique_ips=CASE WHEN enabled=1 AND old_group.enabled=1 THEN LEAST(max_unique_ips,old_group.max_unique_ips) WHEN old_group.enabled=1 THEN old_group.max_unique_ips ELSE max_unique_ips END,
   enabled=GREATEST(enabled,old_group.enabled),window_seconds=GREATEST(window_seconds,old_group.window_seconds),revision=revision+1 WHERE id=target_id;
  UPDATE source_limit_identities SET group_id=target_id WHERE group_id=old_group.id;
  DELETE FROM source_ip_issues WHERE group_id=old_group.id;
  UPDATE source_limit_bindings SET group_id=target_id WHERE group_id=old_group.id;
  DELETE FROM source_limit_groups WHERE id=old_group.id;
 END LOOP;
 INSERT INTO source_limit_identities(owner_id,identity_key,group_id) SELECT p_owner,value,target_id FROM jsonb_array_elements_text(p_plan->'keys') ON CONFLICT(owner_id,identity_key) DO NOTHING;
 INSERT INTO source_limit_index(source_id,snapshot_id,identity_version) VALUES(p_source,p_snapshot,2)
  ON CONFLICT(source_id) DO UPDATE SET snapshot_id=excluded.snapshot_id,identity_version=2;
 UPDATE source_distribution_state SET revision=revision+1 WHERE id=1;
END $fn$;
REVOKE ALL ON FUNCTION source_identity_commit_v1(TEXT,TEXT,TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_identity_commit_v1(TEXT,TEXT,TEXT,JSONB) FROM %I',r);END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION source_identity_commit_v1(TEXT,TEXT,TEXT,JSONB) TO service_role;END IF;
END $roles$;
