ALTER TABLE sources ADD COLUMN refresh_paused INTEGER NOT NULL DEFAULT 0 CHECK(refresh_paused IN (0,1));
ALTER TABLE sources ADD COLUMN distribution_paused INTEGER NOT NULL DEFAULT 0 CHECK(distribution_paused IN (0,1));
ALTER TABLE sources ADD COLUMN deleted_at TEXT;
CREATE INDEX sources_live_owner ON sources(owner_id,deleted_at,status,id);
