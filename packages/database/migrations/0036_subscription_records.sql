ALTER TABLE subscriptions ADD COLUMN record TEXT CHECK(record IS NULL OR json_valid(record));
