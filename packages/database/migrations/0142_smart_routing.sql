ALTER TABLE subscriptions ADD COLUMN routing TEXT
  CHECK (routing IS NULL OR (json_valid(routing) AND json_type(routing) = 'object'));
