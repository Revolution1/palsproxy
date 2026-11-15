CREATE TABLE source_limit_groups (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 max_unique_ips INTEGER NOT NULL DEFAULT 5 CHECK(max_unique_ips BETWEEN 1 AND 1000),
 window_seconds INTEGER NOT NULL DEFAULT 21600 CHECK(window_seconds BETWEEN 300 AND 604800),
 revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE source_limit_bindings (
 source_id TEXT PRIMARY KEY REFERENCES sources(id), group_id TEXT NOT NULL REFERENCES source_limit_groups(id)
);
CREATE INDEX source_limit_bindings_group ON source_limit_bindings(group_id);
CREATE TABLE source_ip_issues (
 group_id TEXT NOT NULL REFERENCES source_limit_groups(id), ip_key TEXT NOT NULL,
 last_issued_at INTEGER NOT NULL, PRIMARY KEY(group_id,ip_key)
);
CREATE INDEX source_ip_issues_window ON source_ip_issues(group_id,last_issued_at);
INSERT INTO source_limit_groups(id,owner_id) SELECT id,owner_id FROM sources;
INSERT INTO source_limit_bindings(source_id,group_id) SELECT id,id FROM sources;
