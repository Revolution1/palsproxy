ALTER TABLE subscriptions ADD COLUMN base_node_count INTEGER
  CHECK (base_node_count IS NULL OR (base_node_count >= 1 AND base_node_count <= 1000));
ALTER TABLE subscriptions ADD COLUMN base_generated_at TEXT
  CHECK ((base_node_count IS NULL AND base_generated_at IS NULL)
    OR (base_node_count IS NOT NULL AND base_generated_at IS NOT NULL));
