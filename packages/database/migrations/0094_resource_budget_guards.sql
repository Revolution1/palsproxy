CREATE TABLE usage_resource_guards (
 id TEXT PRIMARY KEY,
 ok INTEGER NOT NULL CONSTRAINT usage_resource_limit CHECK(ok=1)
);
