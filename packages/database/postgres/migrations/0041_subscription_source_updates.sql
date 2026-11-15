CREATE FUNCTION subscription_source_updates_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;result JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));
BEGIN
 IF p_action<>'subscription_source_updates' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'subscriptions:read','subscriptions',p_input->>'id');
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'sources:read')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF NOT EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=p_input->>'id' AND s.owner_id=actor.id AND s.revision=(p_input->>'revision')::INTEGER FOR SHARE) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 WITH recent AS (
 SELECT j.ordinal AS sequence,j.id,j.source_id,s.name AS source_name,j.refresh_generation,j.state,j.finished_at,j.error_code,j.previous_snapshot_id,j.result_snapshot_id
 FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id
 WHERE j.state IN('succeeded','failed','cancelled') AND j.finished_at IS NOT NULL
 AND EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) x WHERE sub.id=p_input->>'id' AND sub.owner_id=actor.id AND x->>'source_id'=s.id)
 AND source_visible_v1(s,actor.id,CASE WHEN p->>'kind'='key' THEN p->>'key_id' END)
 AND ((p_input->>'time')::BIGINT=0 OR (j.finished_at,j.ordinal)<((p_input->>'time')::BIGINT,(p_input->>'key')::BIGINT))
 ORDER BY j.finished_at DESC,j.ordinal DESC LIMIT 51
 ) SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.finished_at DESC,t.sequence DESC),'[]'::JSONB) INTO result FROM (
 SELECT r.sequence,r.id,r.source_id,r.source_name,r.refresh_generation,r.state,r.finished_at,r.error_code,a.safe_nodes::TEXT AS before_nodes,b.safe_nodes::TEXT AS after_nodes FROM recent r
 LEFT JOIN source_snapshots a ON a.id=r.previous_snapshot_id AND a.source_id=r.source_id LEFT JOIN source_snapshots b ON b.id=r.result_snapshot_id AND b.source_id=r.source_id
 )t;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION subscription_source_updates_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION subscription_source_updates_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION subscription_source_updates_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
