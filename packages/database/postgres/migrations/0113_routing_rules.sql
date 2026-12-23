CREATE TABLE routing_rules (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL CHECK(revision>0),
  active_rules TEXT,
  previous_rules TEXT
);
INSERT INTO routing_rules(id,revision) VALUES(1,1);

CREATE FUNCTION routing_rules_v1(p_action TEXT, p_input JSONB, p_request_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE actor members%ROWTYPE; next_revision INTEGER;
BEGIN
  -- Service-only read during generation, including link downloads and background checks.
  IF p_action='routing_rules_read' THEN
    RETURN (SELECT jsonb_build_object('revision',revision,'active_rules',active_rules,
      'previous_rules',CASE WHEN (p_input->>'history')::boolean THEN previous_rules END)
      FROM routing_rules WHERE id=1);
  END IF;
  IF p_action<>'routing_rules_update' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  SELECT * INTO actor FROM business_actor_v1(p_input->'principal',(p_input->>'now')::bigint,'site:manage');
  IF NOT FOUND OR actor.role NOT IN ('owner','admin') THEN
    RETURN jsonb_build_object('error','forbidden');
  END IF;
  UPDATE routing_rules SET previous_rules=active_rules,active_rules=p_input->>'rules',revision=revision+1
    WHERE id=1 AND revision=(p_input->>'revision')::bigint RETURNING revision INTO next_revision;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','revision_conflict'); END IF;
  INSERT INTO audit_events(id,actor_id,action,resource_id,created_at,request_id,resource_revision)
    VALUES(p_input->>'event_id',actor.id,'site.routing_rules_updated','instance',p_input->>'created_at',p_request_id,next_revision);
  RETURN jsonb_build_object('ok',true);
END $$;
