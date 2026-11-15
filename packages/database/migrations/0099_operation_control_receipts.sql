CREATE TABLE operation_control_receipts (
 id TEXT PRIMARY KEY,
 request_hash TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE INDEX operation_control_receipts_created ON operation_control_receipts(created_at);
