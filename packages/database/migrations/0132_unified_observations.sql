ALTER TABLE machine_heartbeat_journal ADD COLUMN presence_payload TEXT CHECK(presence_payload IS NULL OR (json_valid(presence_payload) AND json_extract(presence_payload,'$.boot_id') IS boot_id AND json_extract(presence_payload,'$.sequence') IS sequence AND json_extract(presence_payload,'$.applied_revision') IS json_extract(payload,'$.applied_revision')));
--> statement-breakpoint
ALTER TABLE machine_heartbeat_journal ADD COLUMN presence_summary TEXT CHECK((presence_payload IS NULL AND presence_summary IS NULL) OR (presence_payload IS NOT NULL AND presence_summary IS NOT NULL AND json_valid(presence_summary)));
--> statement-breakpoint
CREATE INDEX heartbeat_presence_head ON machine_heartbeat_journal(machine_id,received_at,generation,sequence) WHERE presence_payload IS NOT NULL;
--> statement-breakpoint
CREATE VIEW machine_presence_runtime AS
 SELECT j.machine_id,j.boot_id,j.sequence,j.presence_payload AS payload,j.received_at FROM machine_heartbeat_journal j WHERE j.presence_payload IS NOT NULL AND (j.received_at,j.generation,j.sequence)=(SELECT received_at,generation,sequence FROM machine_heartbeat_journal WHERE machine_id=j.machine_id AND presence_payload IS NOT NULL ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1);
--> statement-breakpoint
CREATE VIEW machine_presence_observations AS SELECT machine_id,boot_id,sequence,json_extract(presence_payload,'$.applied_revision') AS applied_revision,json_extract(presence_payload,'$.sampled_at') AS sampled_at,received_at,json_extract(presence_summary,'$.online_members') AS online_members,json_extract(presence_summary,'$.node_counts') AS node_counts,json_extract(presence_payload,'$.coverage') AS coverage FROM machine_heartbeat_journal WHERE presence_payload IS NOT NULL;
--> statement-breakpoint
DROP TRIGGER heartbeat_journal_immutable;
--> statement-breakpoint
CREATE TRIGGER heartbeat_journal_immutable BEFORE UPDATE ON machine_heartbeat_journal WHEN NEW.machine_id IS NOT OLD.machine_id OR NEW.received_at IS NOT OLD.received_at OR NEW.generation IS NOT OLD.generation OR NEW.sequence IS NOT OLD.sequence OR NEW.boot_id IS NOT OLD.boot_id OR NEW.payload IS NOT OLD.payload OR OLD.presence_payload IS NOT NULL OR NEW.presence_payload IS NULL BEGIN SELECT RAISE(ABORT,'immutable heartbeat'); END;
--> statement-breakpoint
DROP TABLE machine_presence;
--> statement-breakpoint
DROP TABLE machine_presence_history;
