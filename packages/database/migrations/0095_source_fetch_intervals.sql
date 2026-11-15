CREATE TABLE source_fetch_attempts (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),
 attempted_at INTEGER NOT NULL CHECK(attempted_at>=0)
);
INSERT INTO source_fetch_attempts(source_id,attempted_at)
 SELECT source_id,MAX(started_at) FROM source_sync_jobs WHERE started_at IS NOT NULL GROUP BY source_id;
