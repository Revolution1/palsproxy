ALTER TABLE node_probe_tasks ADD COLUMN dispatch_token TEXT;
ALTER TABLE node_probe_tasks ADD COLUMN dispatch_until INTEGER;
ALTER TABLE node_probe_tasks ADD COLUMN dispatch_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE node_probe_tasks ADD COLUMN executor_binding TEXT;
