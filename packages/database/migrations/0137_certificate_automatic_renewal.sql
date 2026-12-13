ALTER TABLE certificate_workflows ADD COLUMN renewal_policy_revision INTEGER CHECK(renewal_policy_revision >= 0);
--> statement-breakpoint
CREATE TRIGGER certificate_automatic_renewal AFTER UPDATE OF completed_at ON certificate_tasks
WHEN OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL AND NEW.renewal_node_id IS NULL
BEGIN
  INSERT INTO certificate_renewal_policies(
    node_id,owner_id,base_request_id,creator_key_hash,submitter_kind,state,revision,next_run_at,created_at,updated_at
  )
  SELECT NEW.node_id,NEW.owner_id,NEW.id,NEW.creator_key_hash,w.submitter_kind,'active',1,
    valid_from + (valid_to - valid_from) * 2 / 3,NEW.completed_at,NEW.completed_at
  FROM certificate_workflows w
  JOIN (
    SELECT request_id,unixepoch(receipt_json->>'$.certificate.not_before') AS valid_from,
      unixepoch(receipt_json->>'$.certificate.not_after') AS valid_to
    FROM certificate_issuance_operations WHERE request_id=NEW.id AND state='issued'
  ) i ON i.request_id=w.request_id
  WHERE w.request_id=NEW.id AND w.state='completed' AND w.deploy=1 AND valid_to>valid_from
    AND COALESCE(
      w.renewal_policy_revision,
      CASE WHEN EXISTS(SELECT 1 FROM site_node_dns sd WHERE sd.binding_id=NEW.id AND sd.node_id=NEW.node_id) THEN 0 END
    )=COALESCE((SELECT revision FROM certificate_renewal_policies WHERE node_id=NEW.node_id),0)
  ON CONFLICT(node_id) DO UPDATE SET
    base_request_id=excluded.base_request_id,creator_key_hash=excluded.creator_key_hash,
    submitter_kind=excluded.submitter_kind,state='active',revision=certificate_renewal_policies.revision+1,
    next_run_at=excluded.next_run_at,active_request_id=NULL,last_error=NULL,updated_at=excluded.updated_at;
END;
