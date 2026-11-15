-- Persistent creator authorization, independent from the creating browser session.
ALTER TABLE members ADD COLUMN source_refresh_epoch INTEGER NOT NULL DEFAULT 0 CHECK(source_refresh_epoch>=0);
CREATE TABLE source_refresh_schedules (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),owner_id TEXT NOT NULL REFERENCES members(id),owner_epoch INTEGER NOT NULL,
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>0),interval_seconds INTEGER NOT NULL CHECK(interval_seconds IN(3600,21600,43200,86400)),
 status TEXT NOT NULL CHECK(status IN('active','disabled','blocked')),delegate_key_id TEXT REFERENCES api_keys(id),delegate_key_hash TEXT,
 next_run_at BIGINT,last_attempt_at BIGINT,consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK(consecutive_failures BETWEEN 0 AND 16),blocked_reason TEXT,updated_at BIGINT NOT NULL,
 CHECK((delegate_key_id IS NULL)=(delegate_key_hash IS NULL)),CHECK(status='active' OR next_run_at IS NULL)
);
CREATE INDEX source_refresh_due ON source_refresh_schedules(status,next_run_at,source_id);
CREATE INDEX source_refresh_owner ON source_refresh_schedules(owner_id);
CREATE INDEX source_refresh_key ON source_refresh_schedules(delegate_key_id);
CREATE FUNCTION source_refresh_valid_v1(r source_refresh_schedules,p_now BIGINT) RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 SELECT r.status='active' AND EXISTS(SELECT 1 FROM sources src JOIN members m ON m.id=src.owner_id WHERE src.id=r.source_id AND src.owner_id=r.owner_id AND src.kind='subscription_url' AND src.status='active' AND src.deleted_at IS NULL AND NOT src.refresh_paused AND m.status='active' AND m.source_refresh_epoch=r.owner_epoch)
 AND (r.delegate_key_id IS NULL OR EXISTS(SELECT 1 FROM api_keys k WHERE k.id=r.delegate_key_id AND k.member_id=r.owner_id AND k.token_hash=r.delegate_key_hash AND k.revoked_at IS NULL AND k.expires_at>p_now AND k.scopes::JSONB ? 'sources:write' AND k.resource_policy::JSONB->'sources'->'existing_ids' ? r.source_id));
$fn$;
CREATE FUNCTION source_actor_v1(p JSONB,p_now BIGINT,p_scope TEXT,p_source TEXT DEFAULT NULL) RETURNS SETOF members
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
DECLARE r source_refresh_schedules%ROWTYPE;a JSONB:=p->'authority';
BEGIN
 IF p->>'kind'<>'source_refresh' THEN RETURN QUERY SELECT * FROM business_actor_v1(p,p_now,p_scope,CASE WHEN p_source IS NOT NULL THEN 'sources' END,p_source);RETURN;END IF;
 IF p_scope NOT IN('sources:read','sources:write') OR (p_source IS NOT NULL AND p_source IS DISTINCT FROM a->>'source_id') THEN RETURN;END IF;
 SELECT rs.* INTO r FROM source_refresh_schedules rs JOIN sources src ON src.id=rs.source_id JOIN members m ON m.id=rs.owner_id
 WHERE rs.source_id=a->>'source_id' AND rs.owner_id=p->>'id' AND rs.owner_id=a->>'owner_id' AND rs.generation=(a->>'generation')::INTEGER AND rs.owner_epoch=(a->>'owner_epoch')::INTEGER AND src.revision=(a->>'revision')::INTEGER AND source_refresh_valid_v1(rs,p_now) FOR SHARE OF rs,src,m;
 IF NOT FOUND THEN RETURN;END IF;
 IF r.delegate_key_id IS NOT NULL THEN
  PERFORM id FROM api_keys WHERE id=r.delegate_key_id FOR SHARE;
  IF NOT source_refresh_valid_v1(r,p_now) THEN RETURN;END IF;
 END IF;
 RETURN QUERY SELECT * FROM members WHERE id=r.owner_id;
END $fn$;
CREATE FUNCTION source_refresh_configure_v1(p JSONB,p_source TEXT,p_interval INTEGER,p_now BIGINT) RETURNS VOID
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
BEGIN
 -- Only called inside an authenticated source mutation.
 IF p_interval IS NULL THEN
  UPDATE source_refresh_schedules SET status='disabled',next_run_at=NULL,generation=generation+1,blocked_reason=NULL,consecutive_failures=0,updated_at=p_now WHERE source_id=p_source AND owner_id=p->>'id';RETURN;
 END IF;
 INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,delegate_key_id,delegate_key_hash,next_run_at,updated_at)
 SELECT src.id,m.id,m.source_refresh_epoch,p_interval,'active',CASE WHEN p->>'kind'='key' THEN p->>'key_id' END,CASE WHEN p->>'kind'='key' THEN p->>'hash' END,CASE WHEN NOT src.refresh_paused THEN p_now+p_interval END,p_now FROM sources src JOIN members m ON m.id=src.owner_id WHERE src.id=p_source AND src.owner_id=p->>'id' AND src.kind='subscription_url' AND src.status='active' AND src.deleted_at IS NULL AND m.status='active'
 ON CONFLICT(source_id) DO UPDATE SET owner_epoch=excluded.owner_epoch,interval_seconds=excluded.interval_seconds,status='active',generation=source_refresh_schedules.generation+1,delegate_key_id=excluded.delegate_key_id,delegate_key_hash=excluded.delegate_key_hash,next_run_at=excluded.next_run_at,consecutive_failures=0,blocked_reason=NULL,updated_at=excluded.updated_at;
END $fn$;
CREATE FUNCTION source_refresh_reconcile_v1(p_source TEXT,p_now BIGINT) RETURNS VOID
LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 UPDATE source_refresh_schedules rs SET next_run_at=CASE WHEN source_refresh_valid_v1(rs,p_now) THEN p_now+rs.interval_seconds END,
 status=CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=p_source AND deleted_at IS NOT NULL) THEN 'disabled' ELSE rs.status END,
 generation=rs.generation+CASE WHEN EXISTS(SELECT 1 FROM sources WHERE id=p_source AND deleted_at IS NOT NULL) THEN 1 ELSE 0 END,consecutive_failures=0,updated_at=p_now
 WHERE rs.source_id=p_source AND (rs.status='active' OR EXISTS(SELECT 1 FROM sources WHERE id=p_source AND deleted_at IS NOT NULL));
$fn$;
CREATE FUNCTION source_refresh_finish_v1(p_job JSONB,p_succeeded BOOLEAN,p_blocked TEXT,p_now BIGINT) RETURNS VOID
LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path FROM CURRENT AS $fn$
 UPDATE source_refresh_schedules rs SET status=CASE WHEN p_blocked IS NOT NULL THEN 'blocked' ELSE 'active' END,blocked_reason=p_blocked,generation=rs.generation+CASE WHEN p_blocked IS NOT NULL THEN 1 ELSE 0 END,
 next_run_at=CASE WHEN p_blocked IS NOT NULL THEN NULL WHEN p_succeeded THEN p_now+rs.interval_seconds ELSE p_now+LEAST(rs.interval_seconds::BIGINT*(1::BIGINT << LEAST(rs.consecutive_failures+1,16)),86400) END,
 consecutive_failures=CASE WHEN p_succeeded THEN 0 ELSE LEAST(rs.consecutive_failures+1,16) END,updated_at=p_now
 WHERE rs.source_id=p_job->>'source_id' AND rs.generation=(p_job->>'refresh_generation')::INTEGER AND rs.status='active'
 AND EXISTS(SELECT 1 FROM sources src WHERE src.id=rs.source_id AND src.revision=(p_job->>'expected_revision')::INTEGER+CASE WHEN p_succeeded THEN 1 ELSE 0 END AND src.status='active' AND src.deleted_at IS NULL AND NOT src.refresh_paused)
 AND EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=p_job->>'id' AND j.source_id=rs.source_id AND j.refresh_generation=rs.generation AND j.state='running' AND j.lease_token=p_job->>'lease_token' AND j.lease_until>p_now);
$fn$;
-- Prevent restored members/keys from silently reviving an old creator authorization.
CREATE FUNCTION source_refresh_member_epoch_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN IF OLD.status='active' AND NEW.status<>'active' THEN NEW.source_refresh_epoch:=OLD.source_refresh_epoch+1;END IF;RETURN NEW;END $fn$;
CREATE TRIGGER source_refresh_member_epoch BEFORE UPDATE OF status ON members FOR EACH ROW EXECUTE FUNCTION source_refresh_member_epoch_v1();
CREATE FUNCTION source_refresh_revoke_v1() RETURNS TRIGGER LANGUAGE plpgsql SET search_path FROM CURRENT AS $fn$
BEGIN
 IF TG_TABLE_NAME='members' THEN
  IF OLD.status='active' AND NEW.status<>'active' THEN UPDATE source_refresh_schedules SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason='owner_inactive',updated_at=floor(extract(epoch FROM clock_timestamp()))::BIGINT WHERE owner_id=NEW.id AND status='active';END IF;
 ELSE
  UPDATE source_refresh_schedules rs SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason='delegation_invalid',updated_at=floor(extract(epoch FROM clock_timestamp()))::BIGINT WHERE rs.delegate_key_id=NEW.id AND rs.status='active' AND (NEW.revoked_at IS NOT NULL OR NEW.expires_at<=extract(epoch FROM clock_timestamp()) OR rs.delegate_key_hash<>NEW.token_hash OR NOT NEW.scopes::JSONB ? 'sources:write' OR NOT NEW.resource_policy::JSONB->'sources'->'existing_ids' ? rs.source_id);
 END IF;RETURN NEW;
END $fn$;
CREATE TRIGGER source_refresh_member_revoke AFTER UPDATE OF status ON members FOR EACH ROW EXECUTE FUNCTION source_refresh_revoke_v1();
CREATE TRIGGER source_refresh_key_revoke AFTER UPDATE OF revoked_at,expires_at,scopes,resource_policy,token_hash ON api_keys FOR EACH ROW EXECUTE FUNCTION source_refresh_revoke_v1();

CREATE FUNCTION source_refresh_v1(p_action TEXT,p_input JSONB) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET statement_timeout TO '8s' AS $fn$
DECLARE v_now BIGINT:=floor(extract(epoch FROM clock_timestamp()));v_limit INTEGER:=COALESCE((p_input->>'limit')::INTEGER,10);r source_refresh_schedules%ROWTYPE;src sources%ROWTYPE;k api_keys%ROWTYPE;result JSONB;v_count INTEGER:=0;v_reason TEXT;authority JSONB;
BEGIN
 IF p_action='source_refresh_actor' THEN
  SELECT rs.* INTO r FROM source_refresh_schedules rs WHERE rs.source_id=p_input->>'source_id' AND rs.generation=(p_input->>'generation')::INTEGER;
  SELECT * INTO src FROM sources WHERE id=r.source_id;
  authority:=jsonb_build_object('kind','source_refresh','source_id',r.source_id,'owner_id',r.owner_id,'generation',r.generation,'owner_epoch',r.owner_epoch,'revision',src.revision);
  result:=jsonb_build_object('kind','source_refresh','id',r.owner_id,'authority',authority);
  IF NOT EXISTS(SELECT 1 FROM source_actor_v1(result,v_now,'sources:write',r.source_id)) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  IF r.delegate_key_id IS NOT NULL THEN
   SELECT * INTO k FROM api_keys WHERE id=r.delegate_key_id;
   result:=result||jsonb_build_object('key',jsonb_build_object('key_id',k.id,'hash',k.token_hash,'scopes',k.scopes::JSONB,'policy',k.resource_policy::JSONB));
  END IF;
 ELSIF p_action='source_refresh_dispatch' THEN
  IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR r IN SELECT rs.* FROM source_refresh_schedules rs WHERE rs.next_run_at<=v_now AND source_refresh_valid_v1(rs,v_now) ORDER BY rs.next_run_at,rs.source_id LIMIT v_limit FOR UPDATE SKIP LOCKED LOOP
   IF EXISTS(SELECT 1 FROM source_sync_jobs WHERE source_id=r.source_id AND state IN('queued','running')) THEN CONTINUE;END IF;
   SELECT * INTO src FROM sources WHERE id=r.source_id;
   INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,refresh_generation,created_at) VALUES(gen_random_uuid()::TEXT,r.source_id,src.revision,'queued',r.generation,v_now);
   UPDATE source_refresh_schedules SET last_attempt_at=v_now,updated_at=v_now WHERE source_id=r.source_id;
   v_count:=v_count+1;
  END LOOP;
  result:=jsonb_build_object('queued',v_count);
 ELSIF p_action='source_refresh_invalidate' THEN
  IF v_limit NOT BETWEEN 1 AND 256 THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  FOR r IN SELECT rs.* FROM source_refresh_schedules rs WHERE rs.status='active' AND (
    NOT EXISTS(SELECT 1 FROM sources x JOIN members m ON m.id=x.owner_id WHERE x.id=rs.source_id AND x.owner_id=rs.owner_id AND x.kind='subscription_url' AND x.deleted_at IS NULL AND m.status='active' AND m.source_refresh_epoch=rs.owner_epoch)
    OR (rs.delegate_key_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM api_keys ak WHERE ak.id=rs.delegate_key_id AND ak.member_id=rs.owner_id AND ak.token_hash=rs.delegate_key_hash AND ak.revoked_at IS NULL AND ak.expires_at>v_now AND ak.scopes::JSONB ? 'sources:write' AND ak.resource_policy::JSONB->'sources'->'existing_ids' ? rs.source_id)))
    ORDER BY rs.source_id LIMIT v_limit FOR UPDATE SKIP LOCKED LOOP
   SELECT * INTO src FROM sources WHERE id=r.source_id;
   v_reason:=CASE WHEN src.id IS NULL OR src.owner_id<>r.owner_id OR src.kind<>'subscription_url' OR src.deleted_at IS NOT NULL THEN 'source_unavailable' WHEN NOT EXISTS(SELECT 1 FROM members WHERE id=r.owner_id AND status='active' AND source_refresh_epoch=r.owner_epoch) THEN 'owner_inactive' ELSE 'delegation_invalid' END;
   UPDATE source_refresh_schedules SET status='blocked',generation=generation+1,next_run_at=NULL,blocked_reason=v_reason,updated_at=v_now WHERE source_id=r.source_id;
   v_count:=v_count+1;
  END LOOP;
  result:=jsonb_build_object('invalidated',v_count);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END IF;
 RETURN jsonb_build_object('data',result);
END $fn$;
DO $roles$ DECLARE signature TEXT;r TEXT; BEGIN
 FOREACH signature IN ARRAY ARRAY['source_refresh_valid_v1(source_refresh_schedules,bigint)','source_actor_v1(jsonb,bigint,text,text)','source_refresh_configure_v1(jsonb,text,integer,bigint)','source_refresh_reconcile_v1(text,bigint)','source_refresh_finish_v1(jsonb,boolean,text,bigint)','source_refresh_member_epoch_v1()','source_refresh_revoke_v1()','source_refresh_v1(text,jsonb)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION '||signature||' FROM PUBLIC';
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE 'REVOKE ALL ON FUNCTION '||signature||' FROM '||quote_ident(r);END IF;END LOOP;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION '||signature||' TO service_role';END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON source_refresh_schedules TO service_role;END IF;
END $roles$;
