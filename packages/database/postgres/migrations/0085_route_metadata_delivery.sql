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
 -- Metadata from excluded nodes can affect routing without counting as a node delivery.
 FOR item IN SELECT value FROM jsonb_array_elements(COALESCE(p_input->'route_metadata_sources','[]'::jsonb)) LOOP
  PERFORM 1 FROM sources s WHERE s.id=item->>'id' AND s.revision=(item->>'revision')::INTEGER
   AND s.status='active' AND NOT s.distribution_paused AND source_visible_v1(s,actor.id,v_key)
   AND (p->>'kind'<>'subscription' OR EXISTS(SELECT 1 FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::jsonb) j WHERE sub.id=p->>'subscription_id' AND j->>'source_id'=s.id)) FOR SHARE OF s;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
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
