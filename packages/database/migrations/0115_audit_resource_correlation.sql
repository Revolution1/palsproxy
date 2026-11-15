ALTER TABLE audit_events ADD COLUMN task_id TEXT;
ALTER TABLE audit_events ADD COLUMN resource_revision INTEGER CHECK(resource_revision IS NULL OR resource_revision>0);
-- Only recover an exact, existing task identity. Other historical links remain unknown.
UPDATE audit_events SET task_id=id WHERE action IN ('source.sync_succeeded','source.sync_failed','source.sync_cancelled') AND EXISTS(SELECT 1 FROM source_sync_jobs j WHERE j.id=audit_events.id AND j.source_id=audit_events.resource_id);
