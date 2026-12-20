-- Provider readings are private. Never copy them to the shared source record.
CREATE TABLE machine_traffic_calibrations (
 machine_id TEXT PRIMARY KEY REFERENCES machines(id) ON DELETE CASCADE,
 period_start TEXT NOT NULL, calibrated_at TEXT NOT NULL,
 used_bytes TEXT NOT NULL CHECK (length(used_bytes) BETWEEN 1 AND 19 AND used_bytes NOT GLOB '*[^0-9]*')
);
--> statement-breakpoint
CREATE TRIGGER reset_machine_calibration AFTER UPDATE OF record ON machines
WHEN coalesce(NEW.record->>'reset_day',1)<>coalesce(OLD.record->>'reset_day',1)
 OR coalesce(NEW.record->>'billing_direction','unknown')<>coalesce(OLD.record->>'billing_direction','unknown')
 OR coalesce(NEW.record->>'monthly_traffic_gb',0)<=0
BEGIN
 DELETE FROM machine_traffic_calibrations WHERE machine_id=NEW.id;
END;
