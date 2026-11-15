-- Immutable boot facts fence replay until the owning machine is deleted.
CREATE TABLE machine_heartbeat_boots (
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 boot_id TEXT NOT NULL,
 generation INTEGER NOT NULL CHECK(generation>0),
 PRIMARY KEY(machine_id,boot_id),
 UNIQUE(machine_id,generation)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE machine_heartbeat_journal (
 machine_id TEXT NOT NULL,
 received_at TEXT NOT NULL,
 generation INTEGER NOT NULL,
 sequence INTEGER NOT NULL CHECK(sequence>0),
 boot_id TEXT NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(machine_id,received_at,generation,sequence),
 FOREIGN KEY(machine_id,generation) REFERENCES machine_heartbeat_boots(machine_id,generation) ON DELETE CASCADE,
 CHECK(json_extract(payload,'$.boot_id') IS boot_id AND json_extract(payload,'$.sequence') IS sequence)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX heartbeat_journal_retention ON machine_heartbeat_journal(received_at);
--> statement-breakpoint
CREATE TRIGGER heartbeat_journal_immutable BEFORE UPDATE ON machine_heartbeat_journal
BEGIN SELECT RAISE(ABORT,'immutable heartbeat'); END;
--> statement-breakpoint
CREATE TRIGGER heartbeat_boot_immutable BEFORE UPDATE ON machine_heartbeat_boots
BEGIN SELECT RAISE(ABORT,'immutable heartbeat boot'); END;
--> statement-breakpoint
CREATE TRIGGER heartbeat_boot_keep BEFORE DELETE ON machine_heartbeat_boots
WHEN EXISTS(SELECT 1 FROM machines WHERE id=OLD.machine_id)
BEGIN SELECT RAISE(ABORT,'heartbeat boot tombstone'); END;
--> statement-breakpoint
CREATE TRIGGER heartbeat_journal_order BEFORE INSERT ON machine_heartbeat_journal
WHEN NOT EXISTS(SELECT 1 FROM machine_heartbeat_boots b WHERE b.machine_id=NEW.machine_id AND b.generation=NEW.generation AND b.boot_id=NEW.boot_id
 AND b.generation=(SELECT MAX(generation) FROM machine_heartbeat_boots WHERE machine_id=NEW.machine_id)
 AND NEW.sequence>MAX(0,COALESCE((SELECT CASE WHEN generation=NEW.generation THEN sequence ELSE 0 END FROM machine_heartbeat_journal WHERE machine_id=NEW.machine_id ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1),0)))
 OR EXISTS(SELECT 1 FROM machine_heartbeat_journal WHERE machine_id=NEW.machine_id AND received_at>NEW.received_at)
BEGIN SELECT RAISE(ABORT,'heartbeat order'); END;
--> statement-breakpoint
CREATE TRIGGER heartbeat_journal_keep_latest BEFORE DELETE ON machine_heartbeat_journal
WHEN EXISTS(SELECT 1 FROM machines WHERE id=OLD.machine_id AND enrollment_state<>'revoked') AND NOT EXISTS(
 SELECT 1 FROM machine_heartbeat_journal WHERE machine_id=OLD.machine_id AND (received_at,generation,sequence)>(OLD.received_at,OLD.generation,OLD.sequence))
BEGIN SELECT RAISE(ABORT,'latest heartbeat is retained'); END;
--> statement-breakpoint
-- Current state and resource history derive from the same observations.
CREATE VIEW machine_runtime AS
 SELECT m.id,m.owner_id,m.name,m.revision,m.enrollment_state,m.desired_revision,m.created_at,m.record,
 h.payload AS heartbeat,h.received_at AS last_received_at
 FROM machines m LEFT JOIN machine_heartbeat_journal h ON h.machine_id=m.id AND (h.received_at,h.generation,h.sequence)=(
 SELECT j.received_at,j.generation,j.sequence FROM machine_heartbeat_journal j WHERE j.machine_id=m.id ORDER BY j.received_at DESC,j.generation DESC,j.sequence DESC LIMIT 1);
--> statement-breakpoint
CREATE VIEW machine_resource_observations AS SELECT machine_id,boot_id,sequence,json_extract(payload,'$.sampled_at') AS sampled_at,received_at,COALESCE(json_extract(payload,'$.resources'),'null') AS resources FROM machine_heartbeat_journal;
