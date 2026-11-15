CREATE TABLE subscription_history (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES members(id),
  actor_id TEXT REFERENCES members(id),
  action TEXT NOT NULL CHECK(action IN ('created','updated','restored','baseline')),
  revision INTEGER NOT NULL CHECK(revision>0),
  created_at TEXT NOT NULL,
  node_count INTEGER CHECK(node_count IS NULL OR node_count>=0),
  spec_ciphertext TEXT NOT NULL,
  restored_from TEXT,
  UNIQUE(subscription_id,revision)
);
CREATE INDEX subscription_history_owner ON subscription_history(owner_id,subscription_id,revision DESC);
