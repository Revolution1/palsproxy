CREATE TABLE recipe_shares (
 recipe_id TEXT PRIMARY KEY REFERENCES recipes(id),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),
 published_version INTEGER,
 updated_at TEXT NOT NULL,
 FOREIGN KEY(recipe_id,published_version) REFERENCES recipe_versions(recipe_id,version)
);
--> statement-breakpoint
INSERT INTO recipe_shares(recipe_id,updated_at) SELECT id,updated_at FROM recipes;
--> statement-breakpoint
CREATE TRIGGER recipe_share_initialize AFTER INSERT ON recipes
BEGIN INSERT INTO recipe_shares(recipe_id,updated_at) VALUES(NEW.id,NEW.created_at); END;
--> statement-breakpoint
CREATE INDEX recipe_shares_published ON recipe_shares(published_version,recipe_id);
