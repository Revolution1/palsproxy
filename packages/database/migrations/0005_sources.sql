CREATE TABLE sources (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind='manual'),
 visibility TEXT NOT NULL CHECK(visibility IN ('private','circle','groups')),
 sharing TEXT NOT NULL, record TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1, snapshot_id TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX sources_owner ON sources(owner_id,id);
CREATE TABLE source_snapshots (
 id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id),
 sealed_nodes TEXT NOT NULL, safe_nodes TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX source_snapshots_source ON source_snapshots(source_id,id);
CREATE TABLE source_group_grants (
 source_id TEXT NOT NULL REFERENCES sources(id), group_id TEXT NOT NULL REFERENCES member_groups(id),
 member_id TEXT NOT NULL REFERENCES members(id), PRIMARY KEY(source_id,group_id,member_id)
);
CREATE INDEX source_grants_member ON source_group_grants(member_id,source_id);
CREATE TABLE operation_receipts_v2 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
INSERT INTO operation_receipts_v2 SELECT * FROM operation_receipts;
DROP TABLE operation_receipts;
ALTER TABLE operation_receipts_v2 RENAME TO operation_receipts;
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
CREATE INDEX audit_actor_time ON audit_events(actor_id,created_at DESC,id DESC);
