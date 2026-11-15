ALTER TABLE subscriptions ADD COLUMN script_recipe_id TEXT REFERENCES recipes(id);
ALTER TABLE subscriptions ADD COLUMN script_version INTEGER
CHECK ((script_recipe_id IS NULL AND script_version IS NULL) OR
(script_recipe_id IS NOT NULL AND script_version IS NOT NULL AND script_version>0));
