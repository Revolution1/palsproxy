-- Preserve auto-detection for existing sources. The last detected format remains
-- independent from the user's setting, and no old node snapshot is rewritten.
ALTER TABLE source_remote ADD COLUMN input_format TEXT NOT NULL DEFAULT 'auto'
  CHECK(input_format IN ('auto','clash','uri','base64-uri'));
