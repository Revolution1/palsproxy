ALTER TABLE subscriptions ADD COLUMN default_link_label TEXT NOT NULL DEFAULT '' CHECK(length(default_link_label)<=80);
ALTER TABLE subscriptions ADD COLUMN default_link_status TEXT NOT NULL DEFAULT 'active' CHECK(default_link_status IN ('active','paused'));
ALTER TABLE subscriptions ADD COLUMN default_link_last_download_at INTEGER;
CREATE TABLE subscription_links (
 id TEXT PRIMARY KEY,
 subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
 token_hash TEXT NOT NULL UNIQUE,
 sealed_token TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 last_download_at INTEGER
);
CREATE INDEX subscription_links_parent ON subscription_links(subscription_id,created_at,id);
CREATE TABLE operation_receipts_v8 (
 id TEXT PRIMARY KEY, request_hash TEXT NOT NULL,
 resource_kind TEXT NOT NULL CHECK(resource_kind IN ('group','api_key','invitation','source','subscription','machine','machine_enrollment','node','recipe','subscription_link')),
 resource_id TEXT NOT NULL, response_json TEXT, response_sealed TEXT,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
INSERT INTO operation_receipts_v8 SELECT * FROM operation_receipts;
DROP TABLE operation_receipts;
ALTER TABLE operation_receipts_v8 RENAME TO operation_receipts;
CREATE INDEX operation_receipts_expiry ON operation_receipts(expires_at);
