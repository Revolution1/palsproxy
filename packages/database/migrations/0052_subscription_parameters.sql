ALTER TABLE subscriptions ADD COLUMN template_params TEXT
CHECK (template_params IS NULL OR (template_recipe_id IS NOT NULL AND json_valid(template_params) AND json_type(template_params)='object'));
ALTER TABLE subscriptions ADD COLUMN script_params TEXT
CHECK (script_params IS NULL OR (script_recipe_id IS NOT NULL AND json_valid(script_params) AND json_type(script_params)='object'));
