DROP TRIGGER subscription_template_insert;
--> statement-breakpoint
DROP TRIGGER subscription_template_update;
--> statement-breakpoint
CREATE TRIGGER subscription_template_insert BEFORE INSERT ON subscriptions
WHEN (NEW.template_recipe_id IS NULL)!=(NEW.template_version IS NULL) OR (NEW.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=NEW.template_recipe_id AND r.owner_id=NEW.owner_id AND v.version=NEW.template_version))
BEGIN SELECT RAISE(ABORT,'subscription_template_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER subscription_template_update BEFORE UPDATE OF template_recipe_id,template_version,owner_id ON subscriptions
WHEN (NEW.template_recipe_id IS NULL)!=(NEW.template_version IS NULL) OR (NEW.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=NEW.template_recipe_id AND r.owner_id=NEW.owner_id AND v.version=NEW.template_version))
BEGIN SELECT RAISE(ABORT,'subscription_template_invalid'); END;
