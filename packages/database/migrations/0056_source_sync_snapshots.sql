-- Keep the exact successful sync boundary. Existing jobs remain unknown.
ALTER TABLE source_sync_jobs ADD COLUMN previous_snapshot_id TEXT;
ALTER TABLE source_sync_jobs ADD COLUMN result_snapshot_id TEXT;
CREATE INDEX source_sync_finished ON source_sync_jobs(source_id,finished_at DESC,id DESC);
