CREATE OR REPLACE FUNCTION machine_history_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; result JSONB; v_count INTEGER; v_bytes BIGINT;
BEGIN
 IF p_action='machine_history_prune' THEN
  IF (p_input->>'batch_size')::INTEGER NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'invalid cleanup batch size';END IF;
  WITH page AS MATERIALIZED (SELECT j.machine_id,j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.received_at<p_input->>'cutoff' AND (EXISTS(SELECT 1 FROM machines m WHERE m.id=j.machine_id AND m.enrollment_state='revoked') OR EXISTS(SELECT 1 FROM machine_heartbeat_journal newer WHERE newer.machine_id=j.machine_id AND (newer.received_at,newer.generation,newer.sequence)>(j.received_at,j.generation,j.sequence))) ORDER BY j.received_at LIMIT (p_input->>'batch_size')::INTEGER)
  DELETE FROM machine_heartbeat_journal j USING page WHERE (j.machine_id,j.received_at,j.generation,j.sequence)=(page.machine_id,page.received_at,page.generation,page.sequence);
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN jsonb_build_object('data',jsonb_build_object('deleted',v_count));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF NOT EXISTS(SELECT 1 FROM machines m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id))) THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='machine_traffic_read' THEN
  IF NOT EXISTS(SELECT 1 FROM node_instances WHERE id=p_input->>'node' AND machine_id=p_input->>'machine') THEN RETURN jsonb_build_object('error','not_found');END IF;
  WITH page AS MATERIALIZED(SELECT payload,sample_order,batch_id FROM node_usage_batches WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node' AND sample_order>=p_input->>'start' AND sample_order<p_input->>'end' ORDER BY sample_order,batch_id LIMIT 2001)
  SELECT count(*),COALESCE(sum(length(payload::TEXT)),0),COALESCE(jsonb_agg(payload ORDER BY sample_order,batch_id),'[]'::JSONB) INTO v_count,v_bytes,result FROM page;
  IF v_count>2000 OR v_bytes>8388608 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('boundary',(SELECT removed_through FROM usage_history_boundaries WHERE machine_id=p_input->>'machine' AND node_id=p_input->>'node'),'batches',result);
 ELSIF p_action='machine_presence_history' THEN
  IF p_input->>'node' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM node_instances WHERE id=p_input->>'node' AND machine_id=p_input->>'machine') THEN RETURN jsonb_build_object('error','not_found');END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.sampled_at,r.boot_id,r.sequence),'[]'::JSONB) INTO result FROM (
   SELECT j.boot_id,j.sequence,(j.presence_payload->>'applied_revision')::BIGINT AS applied_revision,j.presence_payload->>'sampled_at' AS sampled_at,
    CASE WHEN p_input->>'node' IS NULL THEN (j.presence_summary->>'online_members')::BIGINT ELSE (SELECT (value->>'online_members')::BIGINT FROM jsonb_array_elements(j.presence_summary->'node_counts') WHERE value->>'node_id'=p_input->>'node') END AS online_members
   FROM machine_heartbeat_journal j WHERE j.machine_id=p_input->>'machine' AND j.presence_payload IS NOT NULL AND j.received_at>=p_input->>'received_from' AND j.received_at<=p_input->>'received_to' AND (j.presence_payload->>'sampled_at')::TIMESTAMPTZ>=(p_input->>'sample_from')::TIMESTAMPTZ AND (j.presence_payload->>'sampled_at')::TIMESTAMPTZ<=(p_input->>'sample_to')::TIMESTAMPTZ ORDER BY j.presence_payload->>'sampled_at',j.boot_id,j.sequence LIMIT 20001)r;
 ELSIF p_action='machine_resource_history' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.received_at,r.boot_id,r.sequence),'[]'::JSONB) INTO result FROM (
   SELECT boot_id,sequence,payload->>'sampled_at' AS sampled_at,received_at,payload->'resources' AS resources FROM machine_heartbeat_journal WHERE machine_id=p_input->>'machine' AND received_at>=p_input->>'lower' AND received_at<p_input->>'to' ORDER BY received_at,boot_id,sequence LIMIT 20001)r;
  IF jsonb_array_length(result)>20000 THEN RETURN jsonb_build_object('error','traffic_range_too_large');END IF;
  result:=jsonb_build_object('machine_id',p_input->>'machine','from',p_input->>'from','to',p_input->>'to','retained_from',p_input->>'retained','points',result);
 ELSE RAISE EXCEPTION 'unknown history action';END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
