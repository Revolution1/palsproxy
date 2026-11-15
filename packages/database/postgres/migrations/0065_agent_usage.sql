-- Keep the same append-only receipts and derived high-water counters as D1.
CREATE TABLE node_usage_epochs (
 machine_id TEXT NOT NULL, node_id TEXT NOT NULL, epoch TEXT NOT NULL, revision BIGINT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(machine_id,node_id,epoch),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id),
 FOREIGN KEY(node_id,revision) REFERENCES node_config_versions(node_id,revision)
);
CREATE TABLE node_usage_batches (
 machine_id TEXT NOT NULL,batch_id TEXT NOT NULL,node_id TEXT NOT NULL,epoch TEXT NOT NULL,
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),payload JSONB NOT NULL,sampled_at TEXT NOT NULL,received_at TEXT NOT NULL,
 sample_order TEXT NOT NULL,delta_payload JSONB NOT NULL CHECK(jsonb_typeof(delta_payload)='array'),
 PRIMARY KEY(machine_id,batch_id), FOREIGN KEY(machine_id,node_id,epoch) REFERENCES node_usage_epochs(machine_id,node_id,epoch)
);
CREATE TABLE node_usage_receipts(machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,batch_id TEXT NOT NULL,payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),PRIMARY KEY(machine_id,batch_id));
CREATE INDEX node_usage_received ON node_usage_batches(machine_id,received_at);
CREATE INDEX usage_detail_retention ON node_usage_batches(received_at,machine_id,batch_id);
CREATE INDEX usage_packed_head ON node_usage_batches(machine_id,node_id,epoch,sample_order DESC,batch_id DESC);
CREATE VIEW node_usage_current_counters AS
 SELECT e.machine_id,e.node_id,e.epoch,j->>'member_id' AS member_id,b.sample_order AS sampled_at,j->>'upload_bytes' AS upload_bytes,j->>'download_bytes' AS download_bytes
 FROM node_usage_epochs e CROSS JOIN LATERAL (SELECT * FROM node_usage_batches WHERE machine_id=e.machine_id AND node_id=e.node_id AND epoch=e.epoch ORDER BY sample_order DESC,batch_id DESC LIMIT 1)b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'members')j;

CREATE FUNCTION agent_usage_receive_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE b JSONB:=p_input->'batch'; v_machine TEXT; v_revision BIGINT; v_hash TEXT; v_delta JSONB; v_inserted INTEGER;
BEGIN
 SELECT machine_id INTO v_machine FROM machine_identity_v1(p_input->>'token_hash');
 IF v_machine IS NULL THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 -- Serialize batches with configuration/revocation changes and other usage writes.
 PERFORM 1 FROM machines WHERE id=v_machine FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM machine_identity_v1(p_input->>'token_hash') WHERE machine_id=v_machine) THEN RETURN jsonb_build_object('error','authentication_required');END IF;
 IF NOT EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=b->>'node_id' AND machine_id=v_machine AND revision=(b->>'revision')::BIGINT AND sealed=1 AND (b->>'sampled_at')::TIMESTAMPTZ>=created_at::TIMESTAMPTZ-INTERVAL '5 minutes')
 OR (SELECT count(*) FROM node_version_members WHERE node_id=b->>'node_id' AND revision=(b->>'revision')::BIGINT)<>jsonb_array_length(b->'members')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(b->'members')j WHERE NOT EXISTS(SELECT 1 FROM node_version_members WHERE node_id=b->>'node_id' AND revision=(b->>'revision')::BIGINT AND member_id=j->>'member_id')) THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT revision INTO v_revision FROM node_usage_epochs WHERE machine_id=v_machine AND node_id=b->>'node_id' AND epoch=b->>'epoch';
 IF FOUND AND v_revision<>(b->>'revision')::BIGINT THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT payload_hash INTO v_hash FROM (SELECT payload_hash FROM node_usage_batches WHERE machine_id=v_machine AND batch_id=b->>'batch_id' UNION ALL SELECT payload_hash FROM node_usage_receipts WHERE machine_id=v_machine AND batch_id=b->>'batch_id')r WHERE payload_hash<>p_input->>'payload_hash' LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(b->'members')j JOIN node_usage_current_counters c ON c.machine_id=v_machine AND c.node_id=b->>'node_id' AND c.epoch=b->>'epoch' AND c.member_id=j->>'member_id'
 WHERE (p_input->>'sample_order'>=c.sampled_at AND ((j->>'upload_bytes')::NUMERIC<c.upload_bytes::NUMERIC OR (j->>'download_bytes')::NUMERIC<c.download_bytes::NUMERIC))
 OR (p_input->>'sample_order'<=c.sampled_at AND ((j->>'upload_bytes')::NUMERIC>c.upload_bytes::NUMERIC OR (j->>'download_bytes')::NUMERIC>c.download_bytes::NUMERIC))) THEN RETURN jsonb_build_object('error','usage_batch_conflict');END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('member_id',j->>'member_id','upload_bytes',GREATEST(0,(j->>'upload_bytes')::NUMERIC-COALESCE(c.upload_bytes::NUMERIC,0))::TEXT,'download_bytes',GREATEST(0,(j->>'download_bytes')::NUMERIC-COALESCE(c.download_bytes::NUMERIC,0))::TEXT) ORDER BY j->>'member_id'),'[]'::JSONB) INTO v_delta
 FROM jsonb_array_elements(b->'members')j LEFT JOIN node_usage_current_counters c ON c.machine_id=v_machine AND c.node_id=b->>'node_id' AND c.epoch=b->>'epoch' AND c.member_id=j->>'member_id';
 INSERT INTO node_usage_epochs VALUES(v_machine,b->>'node_id',b->>'epoch',(b->>'revision')::BIGINT,p_input->>'received_at') ON CONFLICT DO NOTHING;
 INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,sample_order,delta_payload)
 SELECT v_machine,b->>'batch_id',b->>'node_id',b->>'epoch',p_input->>'payload_hash',b,b->>'sampled_at',p_input->>'received_at',p_input->>'sample_order',v_delta
 WHERE NOT EXISTS(SELECT 1 FROM node_usage_receipts WHERE machine_id=v_machine AND batch_id=b->>'batch_id') ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 RETURN jsonb_build_object('data',jsonb_build_object('batch_id',b->>'batch_id','replayed',v_inserted=0));
END $fn$;
CREATE FUNCTION usage_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable usage receipt' USING ERRCODE='23514';END $$;
CREATE TRIGGER usage_receipt_immutable BEFORE UPDATE ON node_usage_batches FOR EACH ROW EXECUTE FUNCTION usage_immutable_v1();
CREATE TRIGGER usage_receipt_tombstone_immutable BEFORE UPDATE ON node_usage_receipts FOR EACH ROW EXECUTE FUNCTION usage_immutable_v1();
REVOKE ALL ON node_usage_epochs,node_usage_batches,node_usage_receipts,node_usage_current_counters FROM PUBLIC;
REVOKE ALL ON FUNCTION agent_usage_receive_v1(JSONB),usage_immutable_v1() FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
 EXECUTE format('REVOKE ALL ON node_usage_epochs,node_usage_batches,node_usage_receipts,node_usage_current_counters FROM %I',r);
 EXECUTE format('REVOKE ALL ON FUNCTION agent_usage_receive_v1(JSONB),usage_immutable_v1() FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON node_usage_epochs,node_usage_batches,node_usage_receipts TO service_role;GRANT SELECT ON node_usage_current_counters TO service_role;GRANT EXECUTE ON FUNCTION agent_usage_receive_v1(JSONB) TO service_role;END IF;
END $$;

CREATE FUNCTION machine_usage_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal'; rows JSONB; result JSONB; v_from TEXT; v_period JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'machines:read')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF NOT EXISTS(SELECT 1 FROM machines m WHERE m.id=p_input->>'machine' AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id))) THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='machine_usage_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.node_id,r.member_id),'[]'::JSONB) INTO rows FROM (
   SELECT c.node_id,n.name AS node_name,n.archived_at IS NOT NULL AS archived,c.member_id,u.display_name,max(c.sampled_at) AS last_sampled_at,sum(c.upload_bytes::NUMERIC)::TEXT AS upload_bytes,sum(c.download_bytes::NUMERIC)::TEXT AS download_bytes
   FROM node_usage_current_counters c JOIN node_instances n ON n.id=c.node_id AND n.machine_id=c.machine_id JOIN members u ON u.id=c.member_id
   WHERE c.machine_id=p_input->>'machine' AND (p_input->>'node_id'='' OR c.node_id=p_input->>'node_id') AND (c.node_id>p_input->>'node' OR (c.node_id=p_input->>'node' AND c.member_id>p_input->>'member'))
   GROUP BY c.node_id,n.name,n.archived_at,c.member_id,u.display_name ORDER BY c.node_id,c.member_id LIMIT 51)r;
  RETURN jsonb_build_object('data',jsonb_build_object('machine_id',p_input->>'machine','basis','reported_epoch_high_watermarks','items',CASE WHEN jsonb_array_length(rows)>50 THEN rows-50 ELSE rows END,'next_cursor',CASE WHEN jsonb_array_length(rows)>50 THEN (rows->49->>'node_id')||'/'||(rows->49->>'member_id') END));
 END IF;
 result:=jsonb_build_object('machine_id',p_input->>'machine','basis','received_deduplicated_deltas','timezone','UTC','observed_at',p_input->>'observed');
 FOREACH v_from IN ARRAY ARRAY['day','month'] LOOP
  SELECT jsonb_build_object('from',p_input->>v_from,'batch_count',count(DISTINCT b.batch_id),'upload_bytes',COALESCE(sum((j->>'upload_bytes')::NUMERIC),0)::TEXT,'download_bytes',COALESCE(sum((j->>'download_bytes')::NUMERIC),0)::TEXT,'total_bytes',COALESCE(sum((j->>'upload_bytes')::NUMERIC+(j->>'download_bytes')::NUMERIC),0)::TEXT) INTO v_period
  FROM node_usage_batches b LEFT JOIN LATERAL jsonb_array_elements(b.delta_payload)j ON TRUE WHERE b.machine_id=p_input->>'machine' AND b.received_at>=p_input->>v_from AND b.received_at<=p_input->>'observed';
  result:=result||jsonb_build_object(v_from,v_period);
 END LOOP;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION machine_usage_v1(TEXT,JSONB) FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION machine_usage_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION machine_usage_v1(TEXT,JSONB) TO service_role;END IF;
END $$;
