-- Keep usage, boot fences and audit history, but never reuse a previous pairing's observations.
ALTER TABLE machines ADD COLUMN deleted_at TEXT;
--> statement-breakpoint
ALTER TABLE machines ADD COLUMN reset_generation INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
DROP VIEW machine_runtime;
--> statement-breakpoint
CREATE VIEW machine_runtime AS
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.created_at,m.record,
 h.payload AS heartbeat,h.received_at AS last_received_at
 FROM machines m LEFT JOIN machine_heartbeat_journal h ON h.machine_id=m.id AND h.generation>m.reset_generation
 AND (h.received_at,h.generation,h.sequence)=(
 SELECT j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.machine_id=m.id ORDER BY j.received_at DESC,j.generation DESC,j.sequence DESC LIMIT 1)
 WHERE m.deleted_at IS NULL;
--> statement-breakpoint
DROP VIEW machine_presence_runtime;
--> statement-breakpoint
CREATE VIEW machine_presence_runtime AS
 SELECT j.machine_id,j.boot_id,j.sequence,j.presence_payload AS payload,j.received_at
 FROM machine_heartbeat_journal j JOIN machines m ON m.id=j.machine_id
 WHERE m.deleted_at IS NULL AND j.generation>m.reset_generation AND j.presence_payload IS NOT NULL
 AND (j.received_at,j.generation,j.sequence)=(SELECT received_at,generation,sequence FROM machine_heartbeat_journal WHERE machine_id=j.machine_id AND presence_payload IS NOT NULL ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1);
