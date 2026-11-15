CREATE TABLE subscription_generation_state (
 subscription_id TEXT PRIMARY KEY REFERENCES subscriptions(id) ON DELETE CASCADE,
 due_at INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT,
 lease_revision INTEGER,
 lease_until INTEGER NOT NULL DEFAULT 0,
 checked_revision INTEGER,
 checked_at TEXT,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','succeeded','failed')),
 error_code TEXT,
 node_count INTEGER,
 fingerprint TEXT,
 output_ciphertext TEXT,
 last_success_at TEXT
);
--> statement-breakpoint
CREATE INDEX subscription_generation_due ON subscription_generation_state(due_at,lease_until);
--> statement-breakpoint
CREATE TABLE subscription_generations (
 sequence INTEGER PRIMARY KEY AUTOINCREMENT,
 subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 configuration_revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('succeeded','failed')),
 node_count INTEGER,
 node_changes TEXT CHECK(node_changes IS NULL OR json_valid(node_changes)),
 error_code TEXT,
 created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX subscription_generations_history ON subscription_generations(subscription_id,sequence DESC);
