-- Independent display/pagination IDs. A table default keeps old login writers
-- compatible without trigger updates changing their affected-row count.
CREATE TABLE sessions_with_public_ids (
 token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
 method TEXT NOT NULL CHECK(method IN ('password','github')), policy_epoch INTEGER NOT NULL,
 credential_version INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 revoked_at INTEGER,
 public_id TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
);
INSERT INTO sessions_with_public_ids(token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at,revoked_at)
 SELECT token_hash,member_id,method,policy_epoch,credential_version,created_at,expires_at,revoked_at FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_with_public_ids RENAME TO sessions;
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE UNIQUE INDEX sessions_public_id ON sessions(public_id);
CREATE INDEX sessions_member_order ON sessions(member_id,created_at DESC,public_id DESC);
