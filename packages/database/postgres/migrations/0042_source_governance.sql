CREATE TABLE source_governance(source_id TEXT PRIMARY KEY REFERENCES sources(id),state TEXT NOT NULL CHECK(state IN('quarantined','review','clear')),reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),snapshot_id TEXT NOT NULL,updated_by TEXT NOT NULL REFERENCES members(id),updated_at BIGINT NOT NULL);
CREATE FUNCTION source_governance_lock_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
BEGIN
 IF (NOT NEW.refresh_paused OR NOT NEW.distribution_paused) AND EXISTS(SELECT 1 FROM source_governance WHERE source_id=NEW.id AND state='quarantined') THEN RAISE EXCEPTION 'source_quarantined';END IF;
 IF OLD.distribution_paused AND NOT NEW.distribution_paused AND NEW.kind='subscription_url' AND EXISTS(SELECT 1 FROM source_governance WHERE source_id=NEW.id AND state='review' AND snapshot_id=NEW.snapshot_id) THEN RAISE EXCEPTION 'source_governance_review_required';END IF;
 IF OLD.distribution_paused AND NOT NEW.distribution_paused THEN UPDATE source_governance SET state='clear',updated_by=NEW.owner_id,updated_at=floor(extract(epoch FROM clock_timestamp())) WHERE source_id=NEW.id AND state='review';END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER source_governance_lock BEFORE UPDATE OF refresh_paused,distribution_paused ON sources FOR EACH ROW EXECUTE FUNCTION source_governance_lock_v1();
CREATE FUNCTION source_governance_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';actor members%ROWTYPE;v_source sources%ROWTYPE;quarantine BOOLEAN:=p_input->'input'->>'action'='quarantine';page JSONB;v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_time TEXT:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,'site:manage');IF NOT FOUND OR actor.role NOT IN('owner','admin') THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action='source_governance_list' THEN
  WITH candidates AS(
   SELECT s.id,s.name,s.owner_id,m.display_name AS owner_name,s.kind,s.visibility,s.status,s.revision,s.refresh_paused,s.distribution_paused,r.last_error AS error_code,CASE WHEN g.state IS NULL THEN NULL ELSE jsonb_build_object('state',g.state,'reason',g.reason,'updated_at',g.updated_at) END AS governance,COALESCE(g.state,'clear') AS governance_state,
   CASE WHEN g.state='quarantined' THEN 'quarantined' WHEN g.state='review' THEN 'review' WHEN s.status='active' AND EXISTS(SELECT 1 FROM source_refresh_schedules rs WHERE rs.source_id=s.id AND rs.status='blocked') THEN 'refresh_blocked' WHEN s.status='active' AND r.last_error IS NOT NULL THEN 'sync_failed' WHEN s.status='active' AND s.kind='subscription_url' AND NOT s.refresh_paused AND r.last_success_at IS NULL THEN 'awaiting_first_sync' END AS attention
   FROM sources s JOIN members m ON m.id=s.owner_id LEFT JOIN source_remote r ON r.source_id=s.id LEFT JOIN source_governance g ON g.source_id=s.id WHERE s.deleted_at IS NULL AND s.id>COALESCE(p_input->>'cursor','')
   AND (COALESCE(p_input->>'q','')='' OR strpos(lower(s.name),lower(p_input->>'q'))>0 OR strpos(lower(m.display_name),lower(p_input->>'q'))>0) AND (COALESCE(p_input->>'source_id','')='' OR s.id=p_input->>'source_id')
  ) SELECT COALESCE(jsonb_agg(to_jsonb(t)-'governance_state'-'attention' ORDER BY t.id),'[]'::JSONB) INTO page FROM(SELECT * FROM candidates WHERE (COALESCE(p_input->>'state','')='' OR governance_state=p_input->>'state') AND (COALESCE(p_input->>'attention','')='' OR (p_input->>'attention'='any' AND attention IS NOT NULL) OR attention=p_input->>'attention') ORDER BY id LIMIT 51)t;
  RETURN jsonb_build_object('data',jsonb_build_object('items',(SELECT COALESCE(jsonb_agg(m ORDER BY n),'[]'::JSONB) FROM jsonb_array_elements(page) WITH ORDINALITY x(m,n) WHERE n<=50),'next_cursor',CASE WHEN jsonb_array_length(page)>50 THEN page->49->>'id' END));
 END IF;
 IF p_action<>'source_governance_update' OR p_input->'input'->>'action' NOT IN('quarantine','release') THEN RETURN jsonb_build_object('error','invalid_input');END IF;
 SELECT * INTO v_source FROM sources WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR quarantine=EXISTS(SELECT 1 FROM source_governance WHERE source_id=v_source.id AND state='quarantined') THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 IF v_source.kind='managed' THEN RETURN jsonb_build_object('error','database_feature_unavailable');END IF;
 UPDATE sources SET refresh_paused=TRUE,distribution_paused=TRUE,revision=revision+1 WHERE id=v_source.id;
 INSERT INTO source_governance VALUES(v_source.id,CASE WHEN quarantine THEN 'quarantined' ELSE 'review' END,p_input->'input'->>'reason',v_source.snapshot_id,actor.id,v_now) ON CONFLICT(source_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,snapshot_id=excluded.snapshot_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,task_id) SELECT j.id,v_source.owner_id,'source.sync_cancelled',v_source.id,v_time,j.id FROM source_sync_jobs j WHERE j.source_id=v_source.id AND j.state IN('queued','running') ON CONFLICT(id) DO NOTHING;
 UPDATE source_sync_jobs SET state='cancelled',finished_at=v_now,error_code='source_quarantined',authorization_sealed=NULL,replacement_sealed=NULL,replacement_headers_sealed=NULL,lease_token=NULL,lease_until=NULL WHERE source_id=v_source.id AND state IN('queued','running');
 PERFORM source_refresh_reconcile_v1(v_source.id,v_now);
 UPDATE subscription_generation_state SET status='pending',checked_revision=NULL,checked_at=NULL,error_code=NULL,fingerprint=NULL,output_ciphertext=NULL,lease_token=NULL,lease_revision=NULL,lease_until=0,due_at=0 WHERE subscription_id IN(SELECT sub.id FROM subscriptions sub CROSS JOIN LATERAL jsonb_array_elements(sub.inputs::JSONB) j WHERE j->>'source_id'=v_source.id);
 INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN quarantine THEN 'source.quarantined' ELSE 'source.quarantine_released' END,v_source.id,v_time,p_request_id);
 RETURN jsonb_build_object('data',NULL);
END $fn$;
REVOKE ALL ON FUNCTION source_governance_lock_v1(),source_governance_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $roles$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION source_governance_lock_v1(),source_governance_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON source_governance TO service_role;GRANT EXECUTE ON FUNCTION source_governance_lock_v1(),source_governance_v1(TEXT,JSONB,TEXT) TO service_role;END IF;
END $roles$;
