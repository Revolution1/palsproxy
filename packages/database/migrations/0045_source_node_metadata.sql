CREATE TABLE source_node_metadata (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  region TEXT CHECK(region IS NULL OR (length(region)=2 AND region GLOB '[A-Z][A-Z]')),
  tags TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tags) AND json_type(tags)='array'),
  PRIMARY KEY(source_id,node_id)
);
