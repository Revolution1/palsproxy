-- Preserve completed task history when upgrading to personal sync activity.
-- Running tasks are recorded by their eventual terminal transaction.
INSERT OR IGNORE INTO audit_events(id,actor_id,action,resource_id,created_at)
SELECT j.id,s.owner_id,'source.sync_'||j.state,j.source_id,
       strftime('%Y-%m-%dT%H:%M:%fZ',j.finished_at,'unixepoch')
FROM source_sync_jobs j JOIN sources s ON s.id=j.source_id
WHERE j.state IN ('succeeded','failed','cancelled') AND j.finished_at IS NOT NULL;
