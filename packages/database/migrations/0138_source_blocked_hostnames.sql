ALTER TABLE source_node_metadata ADD COLUMN blocked_hostnames TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(blocked_hostnames) AND json_type(blocked_hostnames)='array' AND json_array_length(blocked_hostnames)<=16);
