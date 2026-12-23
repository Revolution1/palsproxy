-- Administrative snapshots only. Runtime logs expire separately in the site DO.
ALTER TABLE audit_events ADD COLUMN egress_change TEXT CHECK (egress_change IS NULL OR json_valid(egress_change));
