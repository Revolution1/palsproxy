CREATE TABLE script_execution_runs (
 id TEXT PRIMARY KEY,
 started_at INTEGER NOT NULL,
 finished_at INTEGER,
 state TEXT NOT NULL CHECK(state IN ('running','succeeded','failed')),
 error_code TEXT
);
CREATE INDEX script_execution_runs_time ON script_execution_runs(started_at);
