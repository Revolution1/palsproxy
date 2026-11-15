CREATE TABLE node_probe_tasks (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 machine_revision INTEGER NOT NULL CHECK(machine_revision>0),
 invalidation_event_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 creator_key_hash TEXT,
 profile_ciphertext TEXT,
 target_url TEXT NOT NULL,
 destination TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'awaiting_agent' CHECK(state IN ('awaiting_agent','ready','running','succeeded','failed','cancel_requested','cancelled')),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 updated_at INTEGER NOT NULL,
 agent_epoch TEXT,
 error_code TEXT,
 result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
 usage_json TEXT CHECK(usage_json IS NULL OR json_valid(usage_json)),
 revoke_hash TEXT,
 revoked_at INTEGER
);
CREATE INDEX node_probe_history ON node_probe_tasks(node_id,created_at DESC,id);
CREATE INDEX node_probe_machine ON node_probe_tasks(machine_id,state,created_at);
CREATE INDEX node_probe_budget ON node_probe_tasks(created_at);
CREATE UNIQUE INDEX node_probe_pending ON node_probe_tasks(node_id) WHERE revoked_at IS NULL;
