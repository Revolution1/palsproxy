ALTER TABLE sources ADD COLUMN purposes TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(purposes) AND json_type(purposes)='array' AND json_array_length(purposes)<=16);
