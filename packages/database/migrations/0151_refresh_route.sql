ALTER TABLE source_remote ADD COLUMN refresh_route TEXT NOT NULL DEFAULT 'direct' CHECK(refresh_route IN ('direct','cn'));
ALTER TABLE source_remote ADD COLUMN retry_after_until INTEGER;
