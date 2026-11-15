ALTER TABLE instance_state ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
CREATE TABLE member_groups (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL REFERENCES members(id), created_at TEXT NOT NULL
);
CREATE TABLE member_group_members (
 group_id TEXT NOT NULL REFERENCES member_groups(id), member_id TEXT NOT NULL REFERENCES members(id),
 PRIMARY KEY(group_id,member_id)
);
CREATE TABLE api_keys (
 id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), name TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL, resource_policy TEXT NOT NULL,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX api_keys_member ON api_keys(member_id);
