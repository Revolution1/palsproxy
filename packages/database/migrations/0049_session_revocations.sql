-- Retain command receipts for the authorizing session's lifetime, including
-- response-loss retries after another device has signed in.
CREATE TABLE session_revocations (
 id TEXT PRIMARY KEY,
 session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 revoked_count INTEGER NOT NULL CHECK(revoked_count>=0),
 created_at INTEGER NOT NULL
);
CREATE INDEX session_revocations_session ON session_revocations(session_hash);
