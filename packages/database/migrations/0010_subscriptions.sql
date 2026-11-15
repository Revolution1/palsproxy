CREATE TABLE subscriptions (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL,
 inputs TEXT NOT NULL CHECK(json_valid(inputs)),
 target TEXT NOT NULL CHECK(target='clash-meta'),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 token_hash TEXT NOT NULL UNIQUE,
 sealed_token TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX subscriptions_owner ON subscriptions(owner_id,id);
