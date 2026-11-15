ALTER TABLE operation_receipts DROP CONSTRAINT operation_receipts_resource_kind_check;
ALTER TABLE operation_receipts ADD CHECK(resource_kind IN('invitation','api_key','notice'));
CREATE TABLE notices(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,audience TEXT NOT NULL CHECK(audience IN('all','groups')),group_ids JSONB NOT NULL DEFAULT '[]'::JSONB,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','published','withdrawn')),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),created_by TEXT NOT NULL REFERENCES members(id),created_at BIGINT NOT NULL,updated_at BIGINT NOT NULL,published_at BIGINT,withdrawn_at BIGINT) USING heap;
CREATE INDEX notices_created ON notices(created_at DESC,id DESC);
CREATE INDEX notices_published ON notices(published_at DESC,id DESC) WHERE status='published';
CREATE FUNCTION notice_v1(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path FROM CURRENT SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $fn$
DECLARE p JSONB:=p_input->'principal';v_now BIGINT:=(p_input->>'now')::BIGINT;actor members%ROWTYPE;result JSONB;cfg JSONB:=p_input->'input';r JSONB:=p_input->'receipt';managed BOOLEAN:=COALESCE((p_input->>'managed')::BOOLEAN,FALSE);
BEGIN
 SELECT * INTO actor FROM business_actor_v1(p,v_now,CASE WHEN p_action='notices_list' AND NOT managed THEN 'notices:read' ELSE 'site:manage' END);
 IF NOT FOUND OR ((p_action<>'notices_list' OR managed) AND actor.role NOT IN('owner','admin')) THEN RETURN jsonb_build_object('error','forbidden');END IF;
 IF p_action IN('notice_create','notice_edit') AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(cfg->'group_ids') s LEFT JOIN member_groups g ON g.id=s AND g.status='active' WHERE g.id IS NULL) THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
 CASE p_action
 WHEN 'notices_list' THEN
  WITH visible AS NOT MATERIALIZED(SELECT n.id,n.created_at,n.published_at FROM notices n WHERE managed OR (status='published' AND (audience='all' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(n.group_ids) s JOIN member_groups g ON g.id=s AND g.status='active' JOIN member_group_members gm ON gm.group_id=g.id WHERE gm.member_id=actor.id))))
  ,page AS MATERIALIZED(SELECT n.id FROM visible n WHERE COALESCE(p_input->>'cursor','')='' OR (CASE WHEN managed THEN n.created_at ELSE n.published_at END,n.id)<(SELECT CASE WHEN managed THEN created_at ELSE published_at END,id FROM visible WHERE id=p_input->>'cursor') ORDER BY CASE WHEN managed THEN n.created_at ELSE n.published_at END DESC,n.id DESC LIMIT 51)
  SELECT COALESCE(jsonb_agg(CASE WHEN managed THEN to_jsonb(t) ELSE jsonb_build_object('id',t.id,'title',t.title,'body',t.body,'published_at',t.published_at) END ORDER BY CASE WHEN managed THEN t.created_at ELSE t.published_at END DESC,t.id DESC),'[]'::JSONB) INTO result FROM page JOIN notices t ON t.id=page.id;
 WHEN 'notice_create' THEN
  IF r IS NULL OR r->>'resource_kind' IS DISTINCT FROM 'notice' OR r->>'resource_id' IS DISTINCT FROM p_input->>'id' OR r->>'response_sealed' IS NULL OR r->>'response_json' IS NOT NULL THEN RETURN jsonb_build_object('error','invalid_input');END IF;
  INSERT INTO notices(id,title,body,audience,group_ids,created_by,created_at,updated_at) VALUES(p_input->>'id',cfg->>'title',cfg->>'body',cfg->>'audience',cfg->'group_ids',actor.id,v_now,v_now);
  INSERT INTO operation_receipts VALUES(r->>'id',r->>'request_hash','notice',r->>'resource_id',NULL,r->>'response_sealed',(r->>'created_at')::BIGINT,(r->>'expires_at')::BIGINT);
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'notice.created',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_edit' THEN
  UPDATE notices SET title=cfg->>'title',body=cfg->>'body',audience=cfg->>'audience',group_ids=cfg->'group_ids',updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND status<>'published';
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,'notice.updated',p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_transition' THEN
  IF (p_input->>'publish')::BOOLEAN THEN
   UPDATE notices n SET status='published',published_at=v_now,withdrawn_at=NULL,updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND status<>'published' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(n.group_ids) s LEFT JOIN member_groups g ON g.id=s AND g.status='active' WHERE g.id IS NULL);
  ELSE UPDATE notices SET status='withdrawn',withdrawn_at=v_now,updated_at=v_now,revision=revision+1 WHERE id=p_input->>'id' AND revision=(p_input->>'revision')::INTEGER AND status='published';END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict');END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id) VALUES(p_input->>'audit_id',actor.id,CASE WHEN (p_input->>'publish')::BOOLEAN THEN 'notice.published' ELSE 'notice.withdrawn' END,p_input->>'id',p_input->>'created_at',p_request_id);
 WHEN 'notice_receipt' THEN
  SELECT to_jsonb(o)||jsonb_build_object('available',CASE WHEN n.revision=1 AND n.status='draft' THEN 1 ELSE 0 END) INTO result FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.id=p_input->>'receipt_id' AND o.resource_kind='notice' AND n.created_by=actor.id;
 WHEN 'notice_clean_receipts' THEN
  UPDATE operation_receipts SET response_sealed=NULL,response_json=NULL WHERE id IN(SELECT o.id FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.resource_kind='notice' AND n.created_by=actor.id AND o.expires_at<=v_now AND o.response_sealed IS NOT NULL ORDER BY o.expires_at LIMIT 64);
  DELETE FROM operation_receipts WHERE id IN(SELECT o.id FROM operation_receipts o JOIN notices n ON n.id=o.resource_id WHERE o.resource_kind='notice' AND n.created_by=actor.id AND o.created_at<v_now-604800 ORDER BY o.created_at LIMIT 64);
 ELSE RETURN jsonb_build_object('error','database_feature_unavailable');
 END CASE;
 RETURN jsonb_build_object('data',result);
END $fn$;
REVOKE ALL ON FUNCTION notice_v1(TEXT,JSONB,TEXT) FROM PUBLIC;
DO $grant$
DECLARE r TEXT;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON FUNCTION notice_v1(TEXT,JSONB,TEXT) FROM %I',r);END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN GRANT EXECUTE ON FUNCTION notice_v1(TEXT,JSONB,TEXT) TO service_role;GRANT SELECT,INSERT,UPDATE,DELETE ON notices TO service_role;END IF;
END $grant$;
