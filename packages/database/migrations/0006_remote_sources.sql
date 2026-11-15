PRAGMA defer_foreign_keys = ON;
CREATE TABLE sources_next (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('manual','subscription_url')),
 visibility TEXT NOT NULL CHECK(visibility IN ('private','circle','groups')),
 sharing TEXT NOT NULL, record TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
 revision INTEGER NOT NULL DEFAULT 1, snapshot_id TEXT NOT NULL, created_at TEXT NOT NULL
);
INSERT INTO sources_next SELECT * FROM sources;
DROP TABLE sources;
ALTER TABLE sources_next RENAME TO sources;
CREATE INDEX sources_owner ON sources(owner_id,id);
CREATE TABLE source_remote (
 source_id TEXT PRIMARY KEY REFERENCES sources(id), sealed_url TEXT NOT NULL,
 last_success_at INTEGER NOT NULL, checked_at INTEGER NOT NULL,
 last_error TEXT, format TEXT NOT NULL CHECK(format IN ('clash','uri','base64-uri'))
);
PRAGMA defer_foreign_keys = OFF;
