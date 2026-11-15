-- A URL source exists before its first fetch. Old successful snapshots stay usable.
CREATE TABLE source_remote_next (
 source_id TEXT PRIMARY KEY REFERENCES sources(id), sealed_url TEXT NOT NULL,
 last_success_at INTEGER, checked_at INTEGER, last_error TEXT,
 format TEXT CHECK(format IN ('clash','uri','base64-uri'))
);
INSERT INTO source_remote_next SELECT * FROM source_remote;
DROP TABLE source_remote;
ALTER TABLE source_remote_next RENAME TO source_remote;

CREATE TABLE source_sync_jobs (
 id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id),
 expected_revision INTEGER NOT NULL CHECK(expected_revision>0),
 state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','failed','cancelled')),
 authorization_sealed TEXT, replacement_sealed TEXT,
 created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER,
 lease_token TEXT, lease_until INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
 error_code TEXT
);
CREATE UNIQUE INDEX source_sync_active ON source_sync_jobs(source_id) WHERE state IN ('queued','running');
CREATE INDEX source_sync_pending ON source_sync_jobs(state,lease_until,created_at);
CREATE INDEX source_sync_history ON source_sync_jobs(source_id,created_at DESC,id DESC);
