CREATE FUNCTION certificate_orders_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';c certificate_tasks%ROWTYPE;o certificate_orders%ROWTYPE;v_id TEXT:=p_input->>'id';b JSONB:=p_input->'binding';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_write BOOLEAN:=COALESCE((p_input->>'write')::BOOLEAN,FALSE) OR p_action IN('certificate_order_prepare','certificate_order_claim');v_action TEXT;
BEGIN
 IF p_action='certificate_order_record' THEN
  UPDATE certificate_orders SET state='order_known',order_url=p_input->>'url',updated_at=CASE WHEN state='submitted' THEN v_now ELSE updated_at END WHERE request_id=v_id AND claim_id=p_input->>'claim_id' AND EXISTS(SELECT 1 FROM certificate_tasks t WHERE t.id=v_id AND t.environment=p_input->>'environment') AND (state='submitted' OR (state='order_known' AND order_url=p_input->>'url'));
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',NULL);
 END IF;
 IF p_action IN('certificate_order_prepare','certificate_order_claim') AND COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO c FROM certificate_tasks t WHERE t.id=v_id AND certificate_actor_access_v1(p,t,v_write) FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='certificate_order_read' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
 IF p_action IN('certificate_order_prepare','certificate_order_claim') AND (c.state<>'csr_ready' OR NOT certificate_task_live_v1(c)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='certificate_order_prepare' THEN
  IF c.environment IS DISTINCT FROM p_input->>'environment' OR (p->>'kind'='certificate_workflow' AND NOT EXISTS(SELECT 1 FROM certificate_workflows w WHERE w.request_id=v_id AND w.issuer_origin=b->>'issuer_origin' AND w.issuer_id=b->>'issuer_id' AND w.account_url=b->>'account_url' AND w.account_key_sha256=b->>'account_key_sha256')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO certificate_orders(request_id,account_url,account_key_sha256,issuer_origin,issuer_id,csr_sha256,state,created_at,updated_at) VALUES(c.id,b->>'account_url',b->>'account_key_sha256',b->>'issuer_origin',b->>'issuer_id',c.csr_sha256,'prepared',v_now,v_now) ON CONFLICT(request_id) DO UPDATE SET request_id=excluded.request_id WHERE certificate_orders.account_url=excluded.account_url AND certificate_orders.account_key_sha256=excluded.account_key_sha256 AND certificate_orders.csr_sha256=excluded.csr_sha256 AND certificate_orders.issuer_origin=excluded.issuer_origin AND certificate_orders.issuer_id=excluded.issuer_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  v_action:='node.certificate_order_prepared';
 ELSIF p_action='certificate_order_claim' THEN
  UPDATE certificate_orders SET state='submitted',claim_id=p_input->>'claim_id',updated_at=v_now WHERE request_id=v_id AND state='prepared' AND issuer_origin IS NOT NULL AND issuer_id IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  v_action:='node.certificate_order_submitted';
 ELSIF p_action NOT IN('certificate_order_read','certificate_order_original') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO o FROM certificate_orders WHERE request_id=v_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF v_action IS NOT NULL THEN INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,task_id) VALUES(p_input->>'audit_id',c.owner_id,v_action,v_id,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request_id,CASE WHEN p->>'kind'='certificate_workflow' THEN v_id END);END IF;
 IF p_action IN('certificate_order_original','certificate_order_claim') THEN
  IF o.state='prepared' OR o.issuer_origin IS NULL OR o.issuer_id IS NULL OR (v_write AND (c.state<>'csr_ready' OR NOT certificate_task_live_v1(c))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  RETURN jsonb_build_object('data',jsonb_build_object('request_id',c.id,'machine_id',c.machine_id,'node_id',c.node_id,'node_revision',c.node_revision,'server_name',c.server_name,'csr_pem',c.csr_pem,'csr_sha256',c.csr_sha256,'claim_id',o.claim_id,'issuer_origin',o.issuer_origin,'issuer_id',o.issuer_id,'account_url',o.account_url,'account_key_sha256',o.account_key_sha256));
 END IF;
 RETURN jsonb_build_object('data',(to_jsonb(o)-'claim_id')||jsonb_build_object('authorization_current',certificate_task_live_v1(c) AND c.state='csr_ready' AND o.issuer_origin IS NOT NULL AND o.issuer_id IS NOT NULL));
END $fn$;
REVOKE ALL ON FUNCTION certificate_orders_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_orders_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_orders_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;

CREATE FUNCTION certificate_order_issuer_insert_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.issuer_origin IS NULL OR NEW.issuer_id IS NULL THEN
 RAISE EXCEPTION 'certificate issuer binding required' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_order_issuer_insert_v1() FROM PUBLIC;
CREATE TRIGGER certificate_order_issuer_insert BEFORE INSERT ON certificate_orders FOR EACH ROW EXECUTE FUNCTION certificate_order_issuer_insert_v1();

CREATE FUNCTION certificate_order_issuer_update_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF (NEW.issuer_origin IS NULL)<>(NEW.issuer_id IS NULL)
 OR (OLD.issuer_origin IS NOT NULL AND (NEW.issuer_origin IS DISTINCT FROM OLD.issuer_origin OR NEW.issuer_id IS DISTINCT FROM OLD.issuer_id))
 OR (OLD.issuer_origin IS NULL AND OLD.state<>'prepared' AND (NEW.issuer_origin IS NOT NULL OR NEW.issuer_id IS NOT NULL))
 OR (OLD.state='prepared' AND NEW.state='submitted' AND NEW.issuer_origin IS NULL) THEN
 RAISE EXCEPTION 'certificate issuer binding is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_order_issuer_update_v1() FROM PUBLIC;
CREATE TRIGGER certificate_order_issuer_update BEFORE UPDATE ON certificate_orders FOR EACH ROW EXECUTE FUNCTION certificate_order_issuer_update_v1();

CREATE FUNCTION certificate_orders_immutable_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.request_id<>OLD.request_id OR NEW.account_url<>OLD.account_url OR NEW.account_key_sha256<>OLD.account_key_sha256 OR NEW.csr_sha256<>OLD.csr_sha256 OR NEW.created_at<>OLD.created_at
 OR (OLD.claim_id IS NOT NULL AND NEW.claim_id IS DISTINCT FROM OLD.claim_id)
 OR (OLD.order_url IS NOT NULL AND NEW.order_url IS DISTINCT FROM OLD.order_url)
 OR (OLD.state='prepared' AND NEW.state NOT IN ('prepared','submitted'))
 OR (OLD.state='submitted' AND NEW.state='prepared') OR (OLD.state='order_known' AND NEW.state<>'order_known') THEN
 RAISE EXCEPTION 'certificate order intent is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_orders_immutable_v1() FROM PUBLIC;
CREATE TRIGGER certificate_orders_immutable BEFORE UPDATE ON certificate_orders FOR EACH ROW EXECUTE FUNCTION certificate_orders_immutable_v1();

CREATE FUNCTION certificate_orders_initial_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF NEW.state<>'prepared' OR NOT EXISTS(SELECT 1 FROM certificate_tasks c WHERE c.id=NEW.request_id AND c.state='csr_ready' AND c.csr_sha256=NEW.csr_sha256) THEN
 RAISE EXCEPTION 'certificate order requires prepared CSR' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_orders_initial_v1() FROM PUBLIC;
CREATE TRIGGER certificate_orders_initial BEFORE INSERT ON certificate_orders FOR EACH ROW EXECUTE FUNCTION certificate_orders_initial_v1();

CREATE FUNCTION certificate_orders_preserve_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $trigger$
BEGIN
 IF TRUE THEN
 RAISE EXCEPTION 'certificate order history is retained' USING ERRCODE='23514';
 END IF;
 RETURN OLD;
END $trigger$;
REVOKE ALL ON FUNCTION certificate_orders_preserve_v1() FROM PUBLIC;
CREATE TRIGGER certificate_orders_preserve BEFORE DELETE ON certificate_orders FOR EACH ROW EXECUTE FUNCTION certificate_orders_preserve_v1();
-- Exact-task DNS authority for the shared in-Worker certificate executor.
CREATE FUNCTION certificate_dns_grant_v1(p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';d dns_connections%ROWTYPE;c certificate_tasks%ROWTYPE;result JSONB;actor members%ROWTYPE;
BEGIN
 SELECT * INTO d FROM dns_connections WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::BIGINT AND status='active' FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF d.site_node_id IS NULL AND p->>'kind'<>'certificate_workflow' THEN
  SELECT * INTO actor FROM business_actor_v1(p,floor(extract(epoch FROM clock_timestamp()))::BIGINT,'dns:write','dns_connections',d.id);
  IF NOT FOUND OR d.owner_id<>actor.id THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 ELSE
  SELECT * INTO c FROM certificate_tasks t WHERE t.connection_id=d.id AND t.connection_revision=d.revision AND certificate_actor_access_v1(p,t,TRUE) AND CASE WHEN p->>'kind'='certificate_workflow' AND COALESCE((p->>'cleanup_only')::BOOLEAN,FALSE) THEN certificate_resource_authorized_v1(t) ELSE certificate_task_live_v1(t) END ORDER BY t.created_at DESC,t.id LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF d.site_node_id IS NOT NULL THEN
  SELECT jsonb_build_object('kind','site','name',sd.name,'zone_id',sd.zone_id,'zone_name',sd.zone_name,'instance_id',sd.instance_id) INTO result FROM site_node_dns sd WHERE sd.node_id=c.node_id AND sd.binding_id=d.id;
 ELSE result:=jsonb_build_object('kind','credential','id',d.id,'owner_id',d.owner_id,'revision',d.revision,'token_sealed',d.token_sealed,'zone_id',d.zone_id,'zone_name',d.zone_name,'names',d.names);END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION certificate_dns_grant_v1(JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION certificate_dns_grant_v1(JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION certificate_dns_grant_v1(JSONB) TO service_role;END IF;
END $roles$;
