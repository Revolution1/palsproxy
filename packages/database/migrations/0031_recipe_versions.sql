CREATE TABLE recipes (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 kind TEXT NOT NULL CHECK(kind IN ('script','template')),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX recipes_owner ON recipes(owner_id,id);
--> statement-breakpoint
CREATE TABLE recipe_versions (
 recipe_id TEXT NOT NULL REFERENCES recipes(id),
 version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
 content_ciphertext TEXT NOT NULL CHECK(length(content_ciphertext) BETWEEN 60 AND 600000),
 created_at TEXT NOT NULL,
 PRIMARY KEY(recipe_id,version)
);
--> statement-breakpoint
CREATE TRIGGER recipe_versions_immutable_update BEFORE UPDATE ON recipe_versions
BEGIN SELECT RAISE(ABORT,'recipe_version_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER recipe_versions_immutable_delete BEFORE DELETE ON recipe_versions
BEGIN SELECT RAISE(ABORT,'recipe_version_immutable'); END;
