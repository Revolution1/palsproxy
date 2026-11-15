ALTER TABLE subscription_generations ADD COLUMN task_id TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX subscription_generation_task ON subscription_generations(task_id) WHERE task_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE subscription_generation_requests (
 id TEXT PRIMARY KEY,
 subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
 configuration_revision INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 generation_sequence INTEGER REFERENCES subscription_generations(sequence) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX subscription_generation_request_pending ON subscription_generation_requests(subscription_id,configuration_revision) WHERE generation_sequence IS NULL;
