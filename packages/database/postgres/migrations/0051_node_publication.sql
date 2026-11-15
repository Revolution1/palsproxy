ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe','subscription_restore','subscription_link','subscription_generation','machine','machine_enrollment','node'));
CREATE FUNCTION node_publish_v1(p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';d JSONB:=p_input->'data';actor members%ROWTYPE;m machines%ROWTYPE;v_node TEXT:=d->>'nodeId';v_previous BIGINT:=(d->>'previousRevision')::BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_created TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');v_desired JSONB:=COALESCE(d->'desired_members',d->'members');v_expected JSONB;v_new_source BOOLEAN:=FALSE;
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write','machines',d->>'machineId');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=d->>'machineId' AND owner_id=actor.id AND revision=(d->>'machineRevision')::BIGINT AND enrollment_state='paired' AND desired_revision<9007199254740991 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF (SELECT count(*) FROM node_instances WHERE machine_id=m.id AND archived_at IS NULL AND id<>v_node)>=100 OR EXISTS(SELECT 1 FROM node_instances n LEFT JOIN node_listeners l ON l.node_id=n.id WHERE n.machine_id=m.id AND n.archived_at IS NULL AND n.id<>v_node AND (l.node_id IS NULL OR (l.port<=COALESCE((d->>'portEnd')::INTEGER,(d->>'port')::INTEGER) AND COALESCE(l.port_end,l.port)>=(d->>'port')::INTEGER AND (l.address=p_input->>'address' OR l.wildcard=1 OR (p_input->>'wildcard')::INTEGER=1)))) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF v_previous>0 AND NOT EXISTS(SELECT 1 FROM node_instances n WHERE n.id=v_node AND n.machine_id=m.id AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id)=v_previous) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(v_desired) member_id WHERE NOT EXISTS(SELECT 1 FROM members WHERE id=member_id AND status='active')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF COALESCE((p_input->>'audienceDerived')::BOOLEAN,FALSE) THEN
  SELECT COALESCE(jsonb_agg(value ORDER BY value),'[]'::JSONB) INTO v_expected FROM jsonb_array_elements_text(v_desired);
  IF managed_node_audience_v1(v_node)<>v_expected THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 END IF;
 IF v_previous=0 THEN INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES(v_node,m.id,d->>'name',d->>'protocol',v_created);END IF;
 -- DNS allocation and address changes are part of this same publication transaction.
 PERFORM node_publication_dns_v1(p,d,v_created,p_input->'addresses');
 INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(v_node,m.id,v_previous+1,d->>'ciphertext',v_created);
 INSERT INTO node_version_members(node_id,revision,member_id) SELECT v_node,v_previous+1,value FROM jsonb_array_elements_text(d->'members');
 UPDATE node_config_versions SET sealed=1 WHERE node_id=v_node AND revision=v_previous+1;
 UPDATE node_instances SET name=d->>'name',protocol=d->>'protocol',sharing_managed=CASE WHEN COALESCE((p_input->>'audienceDerived')::BOOLEAN,FALSE) OR COALESCE((p_input->>'sharingManaged')::BOOLEAN,FALSE) THEN 1 ELSE sharing_managed END WHERE id=v_node;
 INSERT INTO node_connection_metadata(node_id,tls_required) VALUES(v_node,CASE WHEN COALESCE((d->>'tlsRequired')::BOOLEAN,d->>'protocol' NOT IN('shadowsocks','mieru')) THEN 1 ELSE 0 END) ON CONFLICT(node_id) DO UPDATE SET tls_required=excluded.tls_required;
 INSERT INTO node_listeners(node_id,machine_id,address,port,wildcard,port_end) VALUES(v_node,m.id,p_input->>'address',(d->>'port')::INTEGER,(p_input->>'wildcard')::INTEGER,COALESCE((d->>'portEnd')::INTEGER,(d->>'port')::INTEGER)) ON CONFLICT(node_id) DO UPDATE SET address=excluded.address,port=excluded.port,wildcard=excluded.wildcard,port_end=excluded.port_end;
 IF v_previous=0 THEN
  IF NOT EXISTS(SELECT 1 FROM machine_managed_sources WHERE machine_id=m.id) THEN
   INSERT INTO sources(id,owner_id,name,kind,visibility,sharing,record,snapshot_id,created_at) VALUES(m.id,m.owner_id,m.name,'managed','private','{"visibility":"private","groups":[],"excluded_member_ids":[]}','{"monthly_cost":null,"currency":"CNY","monthly_traffic_gb":null,"notes":""}',m.id,m.created_at);
   v_new_source:=TRUE;
  END IF;
  IF v_new_source AND p->>'kind'='key' AND EXISTS(SELECT 1 FROM api_keys WHERE id=p->>'key_id' AND scopes::JSONB ? 'sources:write' AND resource_policy::JSONB->'sources'->>'allow_create'='true') THEN
   UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{sources,existing_ids}',(resource_policy::JSONB->'sources'->'existing_ids')||to_jsonb(m.id))::TEXT WHERE id=p->>'key_id' AND jsonb_array_length(resource_policy::JSONB->'sources'->'existing_ids')<100;
   IF NOT FOUND THEN RAISE EXCEPTION 'Source key capacity' USING ERRCODE='23514';END IF;
  END IF;
  INSERT INTO machine_managed_sources(machine_id,source_id) VALUES(m.id,m.id) ON CONFLICT(machine_id) DO NOTHING;
  INSERT INTO source_managed_nodes(source_id,node_id) SELECT source_id,v_node FROM machine_managed_sources WHERE machine_id=m.id;
 END IF;
 UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=v_node);
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
 IF p_input->'receipt' IS NOT NULL AND p_input->'receipt'<>'null'::JSONB THEN
  IF p_input->'receipt'->>'resource_kind' IS DISTINCT FROM 'node' OR p_input->'receipt'->>'resource_id' IS DISTINCT FROM v_node THEN RAISE EXCEPTION 'Invalid node receipt' USING ERRCODE='23514';END IF;
  INSERT INTO operation_receipts VALUES(p_input->'receipt'->>'id',p_input->'receipt'->>'request_hash','node',v_node,p_input->'receipt'->>'response_json',p_input->'receipt'->>'response_sealed',(p_input->'receipt'->>'created_at')::BIGINT,(p_input->'receipt'->>'expires_at')::BIGINT);
 END IF;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.configuration_published',v_node,v_created,p_request_id);
 RETURN jsonb_build_object('data',jsonb_build_object('node_id',v_node,'revision',v_previous+1,'machine_revision',m.revision+1));
END $fn$;
REVOKE ALL ON FUNCTION node_publish_v1(JSONB,TEXT) FROM PUBLIC;
CREATE FUNCTION node_publication_dns_v1(p JSONB,d JSONB,p_created TEXT,p_addresses JSONB) RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE dns JSONB:=d->'siteDNS';v_node TEXT:=d->>'nodeId';v_previous BIGINT:=(d->>'previousRevision')::BIGINT;v_ipv4 JSONB:=COALESCE(p_addresses->'ipv4','[]'::JSONB);v_ipv6 JSONB:=COALESCE(p_addresses->'ipv6','[]'::JSONB);v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_suffix TEXT;
BEGIN
 IF v_previous=0 AND dns IS NOT NULL AND dns<>'null'::JSONB THEN
  v_suffix:=substring(dns->>'template' FROM 2);
  IF right(dns->>'name',length(v_suffix)) IS DISTINCT FROM v_suffix OR left(dns->>'name',length(dns->>'name')-length(v_suffix))!~'^[a-f0-9]{20}$' THEN RAISE EXCEPTION 'Invalid node DNS allocation' USING ERRCODE='23514';END IF;
  INSERT INTO site_node_dns(node_id,binding_id,instance_id,zone_id,zone_name,name,created_at,creator_kind,creator_key_hash) VALUES(v_node,dns->>'binding',dns->>'instance',dns->>'zone_id',dns->>'zone_name',dns->>'name',p_created,p->>'kind',CASE WHEN p->>'kind'='key' THEN p->>'hash' END);
  INSERT INTO dns_connections(id,owner_id,name,provider,zone_id,zone_name,names,revision,status,token_sealed,created_at,updated_at,site_node_id) VALUES(dns->>'binding',p->>'id','Site node authority','cloudflare',dns->>'zone_id',dns->>'zone_name',jsonb_build_array(dns->>'name')::TEXT,1,'active','site-authority',v_now,v_now,v_node);
  IF jsonb_array_length(v_ipv4)+jsonb_array_length(v_ipv6)>0 THEN
   INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(v_node,2,1,v_ipv4::TEXT,v_ipv6::TEXT);
   UPDATE site_node_dns SET state='pending' WHERE node_id=v_node;
  END IF;
 ELSIF v_previous>0 AND d ? 'siteDNSServer' THEN
  IF jsonb_array_length(v_ipv4)+jsonb_array_length(v_ipv6)=0 THEN RAISE EXCEPTION 'Node DNS address required' USING ERRCODE='23514';END IF;
  UPDATE site_node_dns SET operation_kind=CASE WHEN state='configured' THEN 'update' ELSE 'create' END,operation_id=CASE WHEN state='configured' THEN gen_random_uuid()::TEXT END,state='pending',intent='null',desired_ipv4=v_ipv4::TEXT,desired_ipv6=v_ipv6::TEXT,revision=revision+1 WHERE node_id=v_node AND (state='configured' OR (state IN('waiting_address','pending') AND operation_kind='create'));
  IF NOT FOUND THEN RAISE EXCEPTION 'Node DNS changed' USING ERRCODE='23514';END IF;
  INSERT INTO node_dns_expectations(node_id,revision,node_revision,ipv4,ipv6) VALUES(v_node,2,v_previous+1,v_ipv4::TEXT,v_ipv6::TEXT) ON CONFLICT(node_id) DO UPDATE SET revision=node_dns_expectations.revision+1,node_revision=excluded.node_revision,ipv4=excluded.ipv4,ipv6=excluded.ipv6;
 ELSIF v_previous>0 THEN
  UPDATE node_dns_expectations SET node_revision=v_previous+1,revision=revision+1 WHERE node_id=v_node AND node_revision=v_previous AND EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=v_node AND operation_kind='create' AND state IN('waiting_address','pending'));
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION node_publication_dns_v1(JSONB,JSONB,TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION node_publish_v1(JSONB,TEXT),node_publication_dns_v1(JSONB,JSONB,TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION node_publish_v1(JSONB,TEXT),node_publication_dns_v1(JSONB,JSONB,TEXT,JSONB) TO service_role;END IF;
END $roles$;
CREATE FUNCTION node_access_v1(p_action TEXT,p_input JSONB) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_machine machines%ROWTYPE;result JSONB;v_nodes JSONB;
BEGIN
 IF p_action='node_clean_receipts' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  IF (p_input->>'limit') IS NULL OR (p_input->>'limit')::INTEGER NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='node' AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at,id LIMIT (p_input->>'limit')::INTEGER);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind='node' AND created_at<v_now-604800 ORDER BY created_at,id LIMIT (p_input->>'limit')::INTEGER);
  RETURN jsonb_build_object('data',NULL);
 ELSIF p_action='node_receipt' THEN
  SELECT * INTO actor FROM business_actor_v1(p,v_now,'machines:write');
  IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
  SELECT to_jsonb(r)||jsonb_build_object('available',CASE WHEN m.enrollment_state='paired' AND n.archived_at IS NULL AND (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id)=1 AND EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=n.id AND revision=1 AND sealed=1) AND NOT EXISTS(SELECT 1 FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=1 AND member.status<>'active') AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id)) THEN 1 ELSE 0 END) INTO result FROM operation_receipts r JOIN node_instances n ON n.id=r.resource_id JOIN machines m ON m.id=n.machine_id AND m.owner_id=actor.id WHERE r.id=p_input->>'id' AND r.resource_kind='node';
  RETURN jsonb_build_object('data',result);
 ELSIF p_action<>'node_list' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_input->>'scope'='machines:write' THEN 'machines:write' ELSE 'machines:read' END,'machines',p_input->>'machine_id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO v_machine FROM machines WHERE id=p_input->>'machine_id' AND owner_id=actor.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.node_id),'[]'::JSONB) INTO v_nodes FROM(
 SELECT n.id AS node_id,n.name,n.paused,n.archived_at,v.revision,v.config_ciphertext,
 (SELECT jsonb_build_object('name',dns.name,'state',dns.state)::TEXT FROM site_node_dns dns WHERE dns.node_id=n.id) AS site_dns,
 (SELECT COALESCE(jsonb_agg(member_id ORDER BY member_id),'[]'::JSONB)::TEXT FROM node_version_members WHERE node_id=n.id AND revision=v.revision) AS member_ids,
 (SELECT COALESCE(jsonb_agg(g.member_id ORDER BY g.member_id),'[]'::JSONB)::TEXT FROM node_version_members g JOIN members member ON member.id=g.member_id WHERE g.node_id=n.id AND g.revision=v.revision AND member.status<>'active') AS inactive_member_ids
 FROM node_instances n LEFT JOIN node_config_versions v ON v.node_id=n.id AND v.sealed=1 AND v.revision=(SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)
 WHERE n.machine_id=v_machine.id AND CASE WHEN p_input->'filter'->>'nodeId' IS NOT NULL THEN n.id=p_input->'filter'->>'nodeId' ELSE (n.archived_at IS NOT NULL)=(COALESCE(p_input->'filter'->>'status','')='archived') AND n.id>COALESCE(p_input->'filter'->>'cursor','') END ORDER BY n.id LIMIT 101
 )row;
 RETURN jsonb_build_object('data',jsonb_build_object('machine',jsonb_build_object('id',v_machine.id,'revision',v_machine.revision,'desired_revision',v_machine.desired_revision),'nodes',v_nodes));
END $fn$;
REVOKE ALL ON FUNCTION node_access_v1(TEXT,JSONB) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION node_access_v1(TEXT,JSONB) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION node_access_v1(TEXT,JSONB) TO service_role;END IF;
END $roles$;

CREATE FUNCTION node_archive_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;m machines%ROWTYPE;n node_instances%ROWTYPE;v_revision BIGINT;v_pending BOOLEAN;v_retained INTEGER;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_created TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='node_archive' OR p_input->>'scope'='machines:write' THEN 'machines:write' ELSE 'machines:read' END,'machines',p_input->>'machine_id');
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=p_input->>'machine_id' AND owner_id=actor.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO n FROM node_instances WHERE id=p_input->>'node_id' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT max(revision) INTO v_revision FROM node_config_versions WHERE node_id=n.id AND sealed=1;
 v_pending:=EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) OR EXISTS(SELECT 1 FROM site_node_dns WHERE node_id=n.id AND state IN('pending','submitting','unconfirmed'));
 SELECT COALESCE((SELECT jsonb_array_length(records::JSONB) FROM node_domain_bindings WHERE node_id=n.id),0) INTO v_retained;
 IF p_action='node_archive_impact' THEN RETURN jsonb_build_object('data',jsonb_build_object('node_id',n.id,'node_revision',v_revision,'machine_revision',m.revision,'can_archive',n.archived_at IS NULL AND NOT v_pending AND m.enrollment_state IN('paired','revoked'),'dns_operation_pending',v_pending,'retained_dns_records',v_retained));END IF;
 IF p_action<>'node_archive' THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 IF v_pending THEN RETURN jsonb_build_object('error','node_dns_pending');END IF;
 IF v_retained>0 AND NOT COALESCE((p_input->>'retain_dns_records')::BOOLEAN,FALSE) THEN RETURN jsonb_build_object('error','dns_retention_confirmation_required');END IF;
 IF m.revision IS DISTINCT FROM (p_input->>'machine_revision')::BIGINT OR v_revision IS DISTINCT FROM (p_input->>'node_revision')::BIGINT OR m.desired_revision>=9007199254740991 OR m.enrollment_state NOT IN('paired','revoked') OR n.archived_at IS NOT NULL THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) SELECT operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,v_now,'node_archived' FROM node_domain_bindings WHERE node_id=n.id;
 DELETE FROM node_domain_bindings WHERE node_id=n.id;
 UPDATE sources SET revision=revision+1 WHERE id IN(SELECT source_id FROM source_managed_nodes WHERE node_id=n.id);
 DELETE FROM source_managed_nodes WHERE node_id=n.id;
 UPDATE node_instances SET archived_at=v_created WHERE id=n.id;
 DELETE FROM node_listeners WHERE node_id=n.id;
 UPDATE machines SET revision=revision+1,desired_revision=desired_revision+1 WHERE id=m.id;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'node.archived',n.id,v_created,p_request_id);
 RETURN jsonb_build_object('data',jsonb_build_object('ok',TRUE));
END $fn$;
REVOKE ALL ON FUNCTION node_archive_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT;BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION node_archive_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION node_archive_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
