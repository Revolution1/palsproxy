CREATE TABLE schema_meta (version INTEGER PRIMARY KEY CHECK(version = 1));
INSERT INTO schema_meta(version) VALUES (1);
CREATE TABLE members (
  id TEXT PRIMARY KEY,
  normalized_email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','member')),
  status TEXT NOT NULL CHECK(status IN ('pending_verification','active','suspended')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  created_at TEXT NOT NULL
);
-- This singleton is a permanent initialization latch, independent of member count.
CREATE TABLE instance_state (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  site_name TEXT NOT NULL,
  setup_key TEXT NOT NULL UNIQUE,
  setup_request_hash TEXT NOT NULL,
  initialized_at TEXT NOT NULL
);
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
