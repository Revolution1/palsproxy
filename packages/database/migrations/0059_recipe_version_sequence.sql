ALTER TABLE recipes ADD COLUMN last_version INTEGER NOT NULL DEFAULT 1 CHECK(last_version BETWEEN 1 AND 9007199254740991);
--> statement-breakpoint
UPDATE recipes SET last_version=revision;
