ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice','group','source','subscription','recipe','subscription_restore','subscription_link','subscription_generation','machine','machine_enrollment','node','dns_connection','dns_connection_revocation','dns_operation','dns_binding'));
ALTER TABLE dns_operations ADD COLUMN ordinal BIGINT GENERATED ALWAYS AS IDENTITY;
CREATE FUNCTION manual_dns_access_v1(p JSONB,p_machine TEXT,p_connection TEXT,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT EXISTS(SELECT 1 FROM machines m JOIN dns_connections d ON d.owner_id=m.owner_id WHERE m.id=p_machine AND d.id=p_connection AND m.owner_id=p->>'id' AND (p->>'kind'='session' OR EXISTS(
 SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.token_hash=p->>'hash' AND k.scopes::JSONB ? 'machines:read' AND (NOT p_write OR k.scopes::JSONB ? 'machines:write') AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id AND (d.site_node_id IS NOT NULL OR (k.scopes::JSONB ? CASE WHEN p_write THEN 'dns:write' ELSE 'dns:read' END AND k.resource_policy::JSONB->'dns_connections'->'existing_ids' ? d.id)))))
$$;
CREATE FUNCTION manual_dns_connection_access_v1(p JSONB,p_id TEXT,p_write BOOLEAN) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT EXISTS(SELECT 1 FROM dns_connections d WHERE d.id=p_id AND d.owner_id=p->>'id' AND d.site_node_id IS NULL AND (p->>'kind'='session' OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.token_hash=p->>'hash' AND k.scopes::JSONB ? CASE WHEN p_write THEN 'dns:write' ELSE 'dns:read' END AND k.resource_policy::JSONB->'dns_connections'->'existing_ids' ? d.id)))
$$;
CREATE FUNCTION manual_dns_live_v1(p JSONB,p_machine TEXT,p_node TEXT,i JSONB,p_recovering BOOLEAN DEFAULT FALSE) RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
 SELECT EXISTS(SELECT 1 FROM node_instances n JOIN machines m ON m.id=n.machine_id JOIN dns_connections d ON d.owner_id=m.owner_id WHERE m.id=p_machine AND n.id=p_node AND n.archived_at IS NULL AND d.id=i->>'connection_id' AND d.status='active' AND d.revision=(i->>'connection_revision')::BIGINT AND CASE WHEN p_recovering THEN (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)>=(i->>'node_revision')::BIGINT ELSE (SELECT max(revision) FROM node_config_versions WHERE node_id=n.id AND sealed=1)=(i->>'node_revision')::BIGINT END AND manual_dns_access_v1(p,m.id,d.id,TRUE))
$$;
CREATE FUNCTION manual_dns_audit_v1(x JSONB,p_action TEXT,p_resource TEXT,p_kind TEXT,p_receipt_resource TEXT,p_request TEXT) RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $$
DECLARE r JSONB:=x->'receipt';BEGIN
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(x->>'audit_id',x->'principal'->>'id',p_action,p_resource,to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_request);
 IF r IS NOT NULL AND r<>'null'::JSONB THEN
  IF r->>'resource_kind' IS DISTINCT FROM p_kind OR r->>'resource_id' IS DISTINCT FROM p_receipt_resource THEN RAISE EXCEPTION 'invalid DNS receipt' USING ERRCODE='23514';END IF;
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash',p_kind,p_receipt_resource,r->>'response_json',r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
 END IF;
END $$;
CREATE FUNCTION manual_dns_connections_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';d dns_connections%ROWTYPE;k api_keys%ROWTYPE;r operation_receipts%ROWTYPE;result JSONB;v_id TEXT:=x->>'id';v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_available BOOLEAN:=FALSE;v_count INTEGER;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='manual_dns_clean_receipts' THEN
  v_count:=(x->>'limit')::INTEGER;IF v_count NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  UPDATE operation_receipts SET response_json=NULL,response_sealed=NULL WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('dns_connection','dns_connection_revocation','dns_operation','dns_binding') AND expires_at<=v_now AND (response_json IS NOT NULL OR response_sealed IS NOT NULL) ORDER BY expires_at,id LIMIT v_count);
  DELETE FROM operation_receipts WHERE id IN(SELECT id FROM operation_receipts WHERE resource_kind IN('dns_connection','dns_connection_revocation','dns_operation','dns_binding') AND created_at<v_now-604800 ORDER BY created_at,id LIMIT v_count);
 ELSIF p_action='manual_dns_receipt' THEN
  SELECT * INTO r FROM operation_receipts WHERE id=v_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('data',NULL);END IF;
  IF x->>'category'='connection' THEN
   SELECT EXISTS(SELECT 1 FROM dns_connections WHERE id=r.resource_id AND manual_dns_connection_access_v1(p,id,TRUE) AND ((r.resource_kind='dns_connection' AND status='active') OR (r.resource_kind='dns_connection_revocation' AND status='revoked'))) INTO v_available;
  ELSIF x->>'category'='binding' THEN
   SELECT EXISTS(SELECT 1 FROM (SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_bindings UNION ALL SELECT node_id,operation_id,owner_id,connection_id FROM node_domain_binding_history)b JOIN node_instances n ON n.id=b.node_id WHERE b.operation_id=r.resource_id AND r.resource_kind='dns_binding' AND b.owner_id=p->>'id' AND manual_dns_access_v1(p,n.machine_id,b.connection_id,TRUE)) INTO v_available;
  ELSE SELECT EXISTS(SELECT 1 FROM dns_operations o WHERE o.id=r.resource_id AND r.resource_kind='dns_operation' AND o.owner_id=p->>'id' AND manual_dns_access_v1(p,o.machine_id,o.connection_id,TRUE)) INTO v_available;END IF;
  result:=to_jsonb(r)||jsonb_build_object('available',CASE WHEN v_available THEN 1 ELSE 0 END);
 ELSIF p_action='dns_connection_list' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(row) ORDER BY row.id),'[]'::JSONB) INTO result FROM (SELECT id,name,provider,zone_id,zone_name,names::JSONB,revision,status,created_at,updated_at,'not_checked'::TEXT AS verification FROM dns_connections WHERE id>COALESCE(x->>'cursor','') AND manual_dns_connection_access_v1(p,id,FALSE) ORDER BY id LIMIT 51)row;
  result:=jsonb_build_object('items',CASE WHEN jsonb_array_length(result)>50 THEN result-50 ELSE result END,'next_cursor',CASE WHEN jsonb_array_length(result)>50 THEN result->49->>'id' END);
 ELSIF p_action='dns_connection_create' THEN
  PERFORM 1 FROM members WHERE id=p->>'id' FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'dns:write')) OR (SELECT count(*) FROM dns_connections WHERE owner_id=p->>'id' AND status='active' AND site_node_id IS NULL)>=20 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p->>'kind'='key' THEN SELECT * INTO k FROM api_keys WHERE id=p->>'key_id' FOR UPDATE;IF NOT COALESCE((k.resource_policy::JSONB->'dns_connections'->>'allow_create')::BOOLEAN,FALSE) OR jsonb_array_length(k.resource_policy::JSONB->'dns_connections'->'existing_ids')>=100 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;END IF;
  INSERT INTO dns_connections(id,owner_id,name,provider,zone_id,zone_name,names,revision,status,token_sealed,created_at,updated_at) VALUES(v_id,p->>'id',x->'input'->>'name','cloudflare',x->'input'->>'zone_id',x->'input'->>'zone_name',(x->'input'->'names')::TEXT,1,'active',x->>'sealed',v_now,v_now);
  IF p->>'kind'='key' THEN UPDATE api_keys SET resource_policy=jsonb_set(resource_policy::JSONB,'{dns_connections,existing_ids}',(resource_policy::JSONB->'dns_connections'->'existing_ids')||jsonb_build_array(v_id))::TEXT WHERE id=k.id;END IF;
  PERFORM manual_dns_audit_v1(x,'dns_connection.created',v_id,'dns_connection',v_id,p_request);
 ELSE
  SELECT * INTO d FROM dns_connections WHERE id=v_id AND manual_dns_connection_access_v1(p,id,p_action<>'dns_connection_read') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error',CASE WHEN p_action='dns_connection_read' THEN 'not_found' ELSE 'revision_conflict' END);END IF;
  IF p_action='dns_connection_read' THEN result:=to_jsonb(d)-'owner_id'-'token_sealed'-'site_node_id'||jsonb_build_object('names',d.names::JSONB,'verification','not_checked');
  ELSE
   IF d.status<>'active' OR d.revision IS DISTINCT FROM (x->>'revision')::BIGINT OR d.revision>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='dns_connection_credential' THEN result:=to_jsonb(d);
   ELSIF p_action='dns_connection_replace' THEN
    UPDATE dns_connections SET revision=revision+1,token_sealed=x->>'sealed',status=CASE WHEN x->>'sealed' IS NULL THEN 'revoked' ELSE 'active' END,updated_at=v_now WHERE id=v_id;
    PERFORM manual_dns_audit_v1(x,CASE WHEN x->>'sealed' IS NULL THEN 'dns_connection.revoked' ELSE 'dns_connection.rotated' END,v_id,CASE WHEN x->>'sealed' IS NULL THEN 'dns_connection_revocation' ELSE 'dns_connection' END,v_id,p_request);
   ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
CREATE FUNCTION manual_dns_previews_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=x->'principal';i JSONB:=x->'input';v JSONB:=x->'data';m machines%ROWTYPE;n node_instances%ROWTYPE;d dns_connections%ROWTYPE;b node_domain_bindings%ROWTYPE;result JSONB;v_preview JSONB;v_stored JSONB;v_node_revision BIGINT;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_changed INTEGER;v_available BOOLEAN;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 SELECT * INTO m FROM machines WHERE id=x->>'machine' AND owner_id=p->>'id' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT * INTO n FROM node_instances WHERE id=x->>'node' AND machine_id=m.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
 SELECT max(revision) INTO v_node_revision FROM node_config_versions WHERE node_id=n.id AND sealed=1;
 IF p_action='manual_dns_binding_read' THEN
  IF p->>'kind'='key' AND NOT EXISTS(SELECT 1 FROM api_keys k WHERE k.id=p->>'key_id' AND k.scopes::JSONB ? 'machines:read' AND k.scopes::JSONB ? 'dns:read' AND k.resource_policy::JSONB->'machines'->'existing_ids' ? m.id) THEN RETURN jsonb_build_object('error','not_found');END IF;
  SELECT jsonb_build_object('active',(SELECT to_jsonb(row) FROM(SELECT binding_row.*,o.node_revision,connection_row.name AS connection_name,connection_row.status AS connection_status,CASE WHEN manual_dns_access_v1(p,m.id,connection_row.id,FALSE) THEN 1 ELSE 0 END AS available FROM node_domain_bindings binding_row JOIN dns_operations o ON o.id=binding_row.operation_id JOIN dns_connections connection_row ON connection_row.id=binding_row.connection_id WHERE binding_row.node_id=n.id AND binding_row.owner_id=m.owner_id AND connection_row.owner_id=m.owner_id)row),
   'latest_detached',(SELECT to_jsonb(row) FROM(SELECT h.*,o.node_revision,connection_row.name AS connection_name,connection_row.status AS connection_status,CASE WHEN manual_dns_access_v1(p,m.id,connection_row.id,FALSE) THEN 1 ELSE 0 END AS available FROM node_domain_binding_history h JOIN dns_operations o ON o.id=h.operation_id JOIN dns_connections connection_row ON connection_row.id=h.connection_id WHERE h.node_id=n.id AND h.owner_id=m.owner_id AND connection_row.owner_id=m.owner_id AND h.reason<>'updated' ORDER BY h.detached_at DESC,h.operation_id DESC LIMIT 1)row)) INTO result;
  IF result->'active'->>'available'='0' OR result->'latest_detached'->>'available'='0' THEN RETURN jsonb_build_object('error','not_found');END IF;
 ELSIF p_action='manual_dns_binding_detach' THEN
  SELECT * INTO b FROM node_domain_bindings WHERE node_id=n.id AND owner_id=m.owner_id AND operation_id=x->>'operation' AND revision=(x->>'revision')::BIGINT AND manual_dns_access_v1(p,m.id,connection_id,TRUE) FOR UPDATE;
  IF NOT FOUND OR n.archived_at IS NOT NULL OR EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO node_domain_binding_history SELECT b.operation_id,b.node_id,b.owner_id,b.connection_id,b.zone_id,b.name,b.records,b.revision,b.created_at,v_now,'manual';
  DELETE FROM node_domain_bindings WHERE node_id=n.id;
  PERFORM manual_dns_audit_v1(x,'node.dns_binding.detached',n.id,'dns_binding',b.operation_id,p_request);
 ELSIF p_action IN('manual_dns_preview_read','manual_dns_mutation_preview_read') THEN
  IF p_action='manual_dns_preview_read' THEN SELECT to_jsonb(q) INTO v_stored FROM node_dns_previews q WHERE node_id=n.id;
  ELSE SELECT to_jsonb(q) INTO v_stored FROM node_dns_mutation_previews q WHERE node_id=n.id;END IF;
  SELECT * INTO d FROM dns_connections WHERE id=v_stored->>'connection_id' AND manual_dns_access_v1(p,m.id,id,FALSE);
  IF NOT FOUND OR n.archived_at IS NOT NULL OR (p_action='manual_dns_preview_read' AND d.status<>'active') THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF d.status<>'active' OR d.revision<>(v_stored->>'connection_revision')::BIGINT OR v_node_revision<>(v_stored->>'node_revision')::BIGINT OR (v_stored->>'expires_at')::BIGINT<=v_now THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action='manual_dns_mutation_preview_read' AND NOT EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=n.id AND operation_id=v_stored->>'binding_operation_id' AND revision=(v_stored->>'binding_revision')::BIGINT AND owner_id=m.owner_id AND connection_id=d.id AND zone_id=d.zone_id AND d.names::JSONB ? name) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  result:=(v_stored->>'preview')::JSONB||jsonb_build_object('consumed',EXISTS(SELECT 1 FROM dns_operations WHERE preview_id=v_stored->>'id'));
 ELSE
  IF NOT manual_dns_live_v1(p,m.id,n.id,i,COALESCE((x->>'recovering')::BOOLEAN,FALSE)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF p_action LIKE 'manual_dns_mutation_%' THEN
   SELECT binding.* INTO b FROM node_domain_bindings binding JOIN dns_connections connection_row ON connection_row.id=binding.connection_id WHERE binding.node_id=n.id AND binding.owner_id=m.owner_id AND binding.connection_id=i->>'connection_id' AND binding.zone_id=connection_row.zone_id AND binding.operation_id=i->>'binding_operation_id' AND binding.revision=(i->>'binding_revision')::BIGINT AND connection_row.names::JSONB ? binding.name FOR UPDATE OF binding;
   IF NOT FOUND OR EXISTS(SELECT 1 FROM dns_operations WHERE node_id=n.id AND state NOT IN('confirmed','cancelled')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  IF p_action='manual_dns_authorize' THEN RETURN jsonb_build_object('data',NULL);
  ELSIF p_action='manual_dns_mutation_context' THEN result:=to_jsonb(b);
  ELSIF p_action IN('manual_dns_preview_save','manual_dns_mutation_preview_save') THEN
   IF (v->>'expires_at')::BIGINT<=v_now THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='manual_dns_preview_save' THEN
    INSERT INTO node_dns_previews(node_id,id,connection_id,node_revision,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(n.id,v->>'id',i->>'connection_id',(i->>'node_revision')::BIGINT,(i->>'connection_revision')::BIGINT,x->>'started_at',(v->>'expires_at')::BIGINT,v::TEXT,i::TEXT,x->>'authority',x->>'records') ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,connection_id=excluded.connection_id,node_revision=excluded.node_revision,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_previews.started_at;
   ELSE
    INSERT INTO node_dns_mutation_previews(node_id,id,binding_operation_id,binding_revision,node_revision,connection_id,connection_revision,started_at,expires_at,preview,intent,authority_fingerprint,records_fingerprint) VALUES(n.id,v->>'id',i->>'binding_operation_id',(i->>'binding_revision')::BIGINT,(i->>'node_revision')::BIGINT,i->>'connection_id',(i->>'connection_revision')::BIGINT,v->>'started_at',(v->>'expires_at')::BIGINT,(v->'preview')::TEXT,(v->'intent')::TEXT,v->>'authority',v->>'records') ON CONFLICT(node_id) DO UPDATE SET id=excluded.id,binding_operation_id=excluded.binding_operation_id,binding_revision=excluded.binding_revision,node_revision=excluded.node_revision,connection_id=excluded.connection_id,connection_revision=excluded.connection_revision,started_at=excluded.started_at,expires_at=excluded.expires_at,preview=excluded.preview,intent=excluded.intent,authority_fingerprint=excluded.authority_fingerprint,records_fingerprint=excluded.records_fingerprint WHERE excluded.started_at>node_dns_mutation_previews.started_at;
   END IF;
   GET DIAGNOSTICS v_changed=ROW_COUNT;IF v_changed<>1 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   PERFORM manual_dns_audit_v1(x,'node.dns_preview.created',n.id,NULL,NULL,p_request);
  ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
CREATE FUNCTION manual_dns_operations_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE
 p JSONB:=x->'principal'; i JSONB:=x->'input'; v JSONB; o dns_operations%ROWTYPE;
 d dns_connections%ROWTYPE; b node_domain_bindings%ROWTYPE;
 v_now BIGINT:=floor(extract(epoch FROM clock_timestamp())); v_state TEXT; result JSONB;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM business_actor_v1(p,v_now,'authenticated')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='manual_dns_latest' THEN
  SELECT * INTO o FROM dns_operations WHERE machine_id=x->>'machine' AND node_id=x->>'node' AND owner_id=p->>'id' AND manual_dns_access_v1(p,machine_id,connection_id,FALSE) ORDER BY created_at DESC,ordinal DESC LIMIT 1;
  RETURN jsonb_build_object('data',CASE WHEN FOUND THEN to_jsonb(o) ELSE NULL END);
 END IF;
 IF p_action IN('manual_dns_prepare_facts','manual_dns_prepare') THEN
  PERFORM 1 FROM machines WHERE id=x->>'machine' AND owner_id=p->>'id' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  PERFORM 1 FROM node_instances WHERE id=x->>'node' AND machine_id=x->>'machine' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='manual_dns_prepare_facts' AND x->'mutation'='true'::JSONB THEN
   SELECT to_jsonb(q) INTO v FROM node_dns_mutation_previews q WHERE node_id=x->>'node' AND id=x->>'preview_id';
  ELSIF p_action='manual_dns_prepare' AND x->>'kind' IN('update','delete') THEN
   SELECT to_jsonb(q) INTO v FROM node_dns_mutation_previews q WHERE node_id=x->>'node' AND id=x->>'preview_id';
  ELSE SELECT to_jsonb(q) INTO v FROM node_dns_previews q WHERE node_id=x->>'node' AND id=x->>'preview_id';END IF;
  IF v IS NULL OR NOT manual_dns_access_v1(p,x->>'machine',v->>'connection_id',TRUE) THEN RETURN jsonb_build_object('error','not_found');END IF;
  IF p_action='manual_dns_prepare_facts' THEN RETURN jsonb_build_object('data',v);END IF;
  SELECT * INTO d FROM dns_connections WHERE id=i->>'connection_id' FOR UPDATE;
  IF NOT manual_dns_live_v1(p,x->>'machine',x->>'node',i,FALSE) OR (v->>'expires_at')::BIGINT<=v_now OR (v->>'preview')::JSONB IS DISTINCT FROM x->'preview' OR (v->>'intent')::JSONB IS DISTINCT FROM x->'stored_intent' OR v->>'authority_fingerprint' IS NULL OR v->>'records_fingerprint' IS NULL OR x->'preview'->>'state' IS DISTINCT FROM 'changes' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF x->>'kind'='create' THEN
   IF EXISTS(SELECT 1 FROM node_domain_bindings WHERE node_id=x->>'node' OR (zone_id=d.zone_id AND name=x->>'name')) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  ELSIF x->>'kind' IN('update','delete') THEN
   SELECT * INTO b FROM node_domain_bindings WHERE node_id=x->>'node' FOR UPDATE;
   IF NOT FOUND OR b.operation_id IS DISTINCT FROM i->>'binding_operation_id' OR b.revision IS DISTINCT FROM (i->>'binding_revision')::BIGINT OR b.owner_id IS DISTINCT FROM p->>'id' OR b.connection_id IS DISTINCT FROM d.id OR b.zone_id IS DISTINCT FROM d.zone_id OR b.name IS DISTINCT FROM x->>'name' OR b.records::JSONB IS DISTINCT FROM x->'mutation'->'managed' OR NOT(d.names::JSONB ? b.name) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO dns_operations(id,node_id,machine_id,owner_id,connection_id,connection_revision,node_revision,preview_id,zone_id,name,preview,intent,authority_fingerprint,records_fingerprint,expires_at,state,revision,created_at,updated_at,kind,mutation)
   VALUES(x->>'id',x->>'node',x->>'machine',p->>'id',d.id,d.revision,(i->>'node_revision')::BIGINT,x->>'preview_id',d.zone_id,x->>'name',v->>'preview',i::TEXT,v->>'authority_fingerprint',v->>'records_fingerprint',(v->>'expires_at')::BIGINT,'prepared',1,v_now,v_now,x->>'kind',CASE WHEN x->>'kind'='create' THEN NULL ELSE (x->'mutation')::TEXT END) RETURNING * INTO o;
  PERFORM manual_dns_audit_v1(x,'node.dns_operation.prepared',o.node_id,'dns_operation',o.id,p_request);
  RETURN jsonb_build_object('data',to_jsonb(o));
 END IF;
 -- Serialize with node changes before claiming provider submission or recording recovery.
 SELECT * INTO o FROM dns_operations WHERE id=x->>'id' AND owner_id=p->>'id';
 IF NOT FOUND OR NOT manual_dns_access_v1(p,o.machine_id,o.connection_id,COALESCE((x->>'write')::BOOLEAN,TRUE)) THEN RETURN jsonb_build_object('error','not_found');END IF;
 IF p_action='manual_dns_operation' THEN RETURN jsonb_build_object('data',to_jsonb(o));END IF;
 PERFORM 1 FROM machines WHERE id=o.machine_id FOR UPDATE;
 PERFORM 1 FROM node_instances WHERE id=o.node_id FOR UPDATE;
 SELECT * INTO o FROM dns_operations WHERE id=o.id FOR UPDATE;
 IF o.revision IS DISTINCT FROM (x->>'revision')::BIGINT OR o.revision>=9007199254740991 THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF p_action='manual_dns_cancel' THEN
  IF o.state<>'prepared' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  v_state:='cancelled';
 ELSE
  i:=o.intent::JSONB||COALESCE(NULLIF(x->'recovery','null'::JSONB),'{}'::JSONB);
  SELECT * INTO d FROM dns_connections WHERE id=i->>'connection_id' FOR UPDATE;
  IF NOT manual_dns_live_v1(p,o.machine_id,o.node_id,i,o.state IN('submitting','unconfirmed','conflict')) OR d.zone_id IS DISTINCT FROM o.zone_id OR NOT(d.names::JSONB ? o.name) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF o.kind<>'create' THEN
   SELECT * INTO b FROM node_domain_bindings WHERE node_id=o.node_id FOR UPDATE;
   IF NOT FOUND OR b.operation_id IS DISTINCT FROM o.intent::JSONB->>'binding_operation_id' OR b.revision IS DISTINCT FROM (o.intent::JSONB->>'binding_revision')::BIGINT OR b.owner_id IS DISTINCT FROM o.owner_id OR b.connection_id IS DISTINCT FROM o.connection_id OR b.zone_id IS DISTINCT FROM o.zone_id OR b.name IS DISTINCT FROM o.name OR b.records::JSONB IS DISTINCT FROM o.mutation::JSONB->'managed' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  END IF;
  IF p_action='manual_dns_claim' THEN
   IF o.kind='create' THEN SELECT to_jsonb(q) INTO v FROM node_dns_previews q WHERE node_id=o.node_id AND id=o.preview_id;
   ELSE SELECT to_jsonb(q) INTO v FROM node_dns_mutation_previews q WHERE node_id=o.node_id AND id=o.preview_id;END IF;
   IF o.state<>'prepared' OR o.expires_at<=v_now OR v IS NULL OR (v->>'expires_at')::BIGINT<=v_now OR o.authority_fingerprint IS DISTINCT FROM x->'evidence'->>'authorityFingerprint' OR o.records_fingerprint IS DISTINCT FROM x->'evidence'->>'recordsFingerprint' THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   v_state:='submitting';
  ELSE
   IF o.state NOT IN('submitting','unconfirmed','conflict') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
   IF p_action='manual_dns_observe' AND x->>'state' IN('unconfirmed','conflict') THEN v_state:=x->>'state';
   ELSIF p_action='manual_dns_complete' AND x->>'expected_kind'=o.kind THEN v_state:='confirmed';
   ELSE RETURN jsonb_build_object('error','invalid_input');END IF;
  END IF;
 END IF;
 UPDATE dns_operations SET state=v_state,revision=revision+1,updated_at=v_now WHERE id=o.id RETURNING * INTO o;
 IF v_state='confirmed' THEN
  IF o.kind='create' THEN
   INSERT INTO node_domain_bindings(node_id,operation_id,owner_id,connection_id,zone_id,name,records,revision,created_at) VALUES(o.node_id,o.id,o.owner_id,d.id,o.zone_id,o.name,x->>'records_text',1,v_now);
  ELSE
   INSERT INTO node_domain_binding_history(operation_id,node_id,owner_id,connection_id,zone_id,name,records,revision,created_at,detached_at,reason) VALUES(b.operation_id,b.node_id,b.owner_id,b.connection_id,b.zone_id,b.name,b.records,b.revision,b.created_at,v_now,CASE WHEN o.kind='delete' THEN 'deleted' ELSE 'updated' END);
   IF o.kind='delete' THEN DELETE FROM node_domain_bindings WHERE node_id=o.node_id;
   ELSE UPDATE node_domain_bindings SET operation_id=o.id,connection_id=d.id,records=x->>'records_text',revision=revision+1,created_at=v_now WHERE node_id=o.node_id;END IF;
  END IF;
 END IF;
 PERFORM manual_dns_audit_v1(x,'node.dns_operation.'||CASE WHEN p_action='manual_dns_observe' THEN 'observed' ELSE v_state END,o.node_id,'dns_operation',o.id,p_request);
 RETURN jsonb_build_object('data',CASE WHEN p_action IN('manual_dns_cancel','manual_dns_observe') THEN NULL ELSE to_jsonb(o) END);
END $fn$;
CREATE FUNCTION manual_dns_v1(p_action TEXT,x JSONB,p_request TEXT) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $$
BEGIN
 IF p_action IN('dns_connection_list','dns_connection_read','dns_connection_create','dns_connection_replace','dns_connection_credential','manual_dns_receipt','manual_dns_clean_receipts') THEN RETURN manual_dns_connections_v1(p_action,x,p_request);
 ELSIF p_action IN('manual_dns_authorize','manual_dns_preview_save','manual_dns_preview_read','manual_dns_mutation_context','manual_dns_mutation_preview_save','manual_dns_mutation_preview_read','manual_dns_binding_read','manual_dns_binding_detach') THEN RETURN manual_dns_previews_v1(p_action,x,p_request);
 ELSIF p_action IN('manual_dns_prepare_facts','manual_dns_prepare','manual_dns_operation','manual_dns_latest','manual_dns_claim','manual_dns_cancel','manual_dns_observe','manual_dns_complete') THEN RETURN manual_dns_operations_v1(p_action,x,p_request);
 END IF;
 RETURN jsonb_build_object('error','invalid_input');
END $$;
REVOKE ALL ON FUNCTION manual_dns_access_v1(JSONB,TEXT,TEXT,BOOLEAN),manual_dns_connection_access_v1(JSONB,TEXT,BOOLEAN),manual_dns_live_v1(JSONB,TEXT,TEXT,JSONB,BOOLEAN),manual_dns_audit_v1(JSONB,TEXT,TEXT,TEXT,TEXT,TEXT),manual_dns_connections_v1(TEXT,JSONB,TEXT),manual_dns_previews_v1(TEXT,JSONB,TEXT),manual_dns_operations_v1(TEXT,JSONB,TEXT),manual_dns_v1(TEXT,JSONB,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION manual_dns_access_v1(JSONB,TEXT,TEXT,BOOLEAN),manual_dns_connection_access_v1(JSONB,TEXT,BOOLEAN),manual_dns_live_v1(JSONB,TEXT,TEXT,JSONB,BOOLEAN),manual_dns_audit_v1(JSONB,TEXT,TEXT,TEXT,TEXT,TEXT),manual_dns_connections_v1(TEXT,JSONB,TEXT),manual_dns_previews_v1(TEXT,JSONB,TEXT),manual_dns_operations_v1(TEXT,JSONB,TEXT),manual_dns_v1(TEXT,JSONB,TEXT) TO service_role;
