-- Record only why a listener was withheld, scoped to the exact machine
-- revision. Configuration, account secrets and certificate keys stay private.
ALTER TABLE node_connection_metadata ADD COLUMN deferred TEXT CHECK(deferred IN ('certificate','access'));
--> statement-breakpoint
ALTER TABLE node_connection_metadata ADD COLUMN deferred_revision INTEGER
 CHECK((deferred_revision IS NULL) = (deferred IS NULL));
--> statement-breakpoint

-- Fleet rejects a different wire configuration at an unchanged revision.
-- A stopped Agent may have applied the old snapshot with idle listeners.
-- A running Agent had to report every listener to acknowledge that snapshot.
UPDATE machines SET desired_revision=desired_revision+1 WHERE id IN (
 SELECT m.id FROM machine_runtime m JOIN node_instances n ON n.machine_id=m.id
 WHERE m.heartbeat->>'applied_revision'=m.desired_revision AND m.heartbeat->>'core_state'='stopped'
 AND n.archived_at IS NULL AND n.paused=0 AND n.protocol NOT IN ('trojan','vless','vmess')
);
