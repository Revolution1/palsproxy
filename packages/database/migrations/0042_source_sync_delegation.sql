-- Existing jobs retain their user authorization and manual origin.
ALTER TABLE source_sync_jobs ADD COLUMN refresh_generation INTEGER
 CHECK(refresh_generation IS NULL OR refresh_generation>0);
