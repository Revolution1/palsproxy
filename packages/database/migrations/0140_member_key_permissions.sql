DROP TRIGGER source_refresh_key_revoked;
--> statement-breakpoint
DROP TRIGGER certificate_renewal_key_revoked;
--> statement-breakpoint
CREATE TRIGGER source_refresh_key_revoked
AFTER UPDATE OF revoked_at,expires_at,token_hash ON api_keys
BEGIN
 UPDATE source_refresh_schedules
 SET status='blocked',generation=generation+1,next_run_at=NULL,
     blocked_reason='delegation_invalid',updated_at=unixepoch()
 WHERE delegate_key_id=NEW.id AND status='active' AND (
   NEW.revoked_at IS NOT NULL OR NEW.expires_at<=unixepoch()
   OR delegate_key_hash<>NEW.token_hash
 );
END;
--> statement-breakpoint
CREATE TRIGGER certificate_renewal_key_revoked
AFTER UPDATE OF revoked_at,expires_at,token_hash ON api_keys
WHEN NEW.revoked_at IS NOT OLD.revoked_at
  OR NEW.expires_at IS NOT OLD.expires_at
  OR NEW.token_hash IS NOT OLD.token_hash
BEGIN
 UPDATE certificate_renewal_policies
 SET state='attention',last_error='authorization_changed',revision=revision+1,updated_at=unixepoch()
 WHERE creator_key_hash=OLD.token_hash AND state='active';
END;
--> statement-breakpoint
ALTER TABLE api_keys DROP COLUMN scopes;
--> statement-breakpoint
ALTER TABLE api_keys DROP COLUMN resource_policy;
