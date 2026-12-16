-- Coarse client labels only. Never store raw user agents or IPs.
ALTER TABLE sessions ADD COLUMN device TEXT CHECK(length(device)<=64);
ALTER TABLE sessions ADD COLUMN last_active_at INTEGER;
