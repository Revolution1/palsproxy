CREATE TABLE notices (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
 audience TEXT NOT NULL CHECK(audience IN('all','groups')), group_ids TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(group_ids)),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','published','withdrawn')),
 revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL REFERENCES members(id),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER, withdrawn_at INTEGER
);
CREATE INDEX notices_visibility ON notices(status,published_at DESC,id DESC);
