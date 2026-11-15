ALTER TABLE source_limit_index ADD COLUMN identity_version INTEGER NOT NULL DEFAULT 1;
CREATE INDEX source_limit_identities_key ON source_limit_identities(identity_key,group_id);
CREATE TABLE source_distribution_state (
 id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 1
);
INSERT INTO source_distribution_state(id) VALUES(1);
