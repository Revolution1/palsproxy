-- Scoped authorization exists only within the deletion transaction.
CREATE TABLE recipe_deletion_guards (recipe_id TEXT PRIMARY KEY REFERENCES recipes(id));
--> statement-breakpoint
DROP TRIGGER recipe_versions_immutable_delete;
--> statement-breakpoint
CREATE TRIGGER recipe_versions_immutable_delete BEFORE DELETE ON recipe_versions
WHEN NOT EXISTS(SELECT 1 FROM recipe_deletion_guards g WHERE g.recipe_id=OLD.recipe_id)
OR EXISTS(SELECT 1 FROM subscriptions s WHERE (s.template_recipe_id=OLD.recipe_id AND s.template_version=OLD.version) OR (s.script_recipe_id=OLD.recipe_id AND s.script_version=OLD.version))
OR EXISTS(SELECT 1 FROM recipe_shares s WHERE s.recipe_id=OLD.recipe_id AND s.published_version=OLD.version)
BEGIN SELECT RAISE(ABORT,'recipe_version_immutable'); END;
