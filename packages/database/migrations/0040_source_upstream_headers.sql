ALTER TABLE source_remote ADD COLUMN sealed_headers TEXT;
ALTER TABLE source_remote ADD COLUMN header_names TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(header_names) AND json_type(header_names)='array');
ALTER TABLE source_sync_jobs ADD COLUMN replacement_headers_sealed TEXT;
