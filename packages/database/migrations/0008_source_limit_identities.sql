-- Keyed identities never store subscription URLs or node credentials in plaintext.
CREATE TABLE source_limit_identities (
 owner_id TEXT NOT NULL REFERENCES members(id),
 identity_key TEXT NOT NULL,
 group_id TEXT NOT NULL REFERENCES source_limit_groups(id),
 PRIMARY KEY(owner_id,identity_key)
);
CREATE INDEX source_limit_identities_group ON source_limit_identities(group_id);
CREATE TABLE source_limit_index (
 source_id TEXT PRIMARY KEY REFERENCES sources(id),
 snapshot_id TEXT NOT NULL REFERENCES source_snapshots(id)
);
