-- Keep dependent link/history/task rows across the parent table rebuild, including CASCADE children.
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
CREATE TABLE subscription_links_target_backup AS SELECT * FROM subscription_links;
--> statement-breakpoint
CREATE TABLE subscription_history_target_backup AS SELECT * FROM subscription_history;
--> statement-breakpoint
CREATE TABLE subscription_generation_state_target_backup AS SELECT * FROM subscription_generation_state;
--> statement-breakpoint
CREATE TABLE subscription_generations_target_backup AS SELECT * FROM subscription_generations;
--> statement-breakpoint
CREATE TABLE subscription_generation_requests_target_backup AS SELECT * FROM subscription_generation_requests;
--> statement-breakpoint
DROP TRIGGER usage_content_subscription_history_insert;
--> statement-breakpoint
DROP TRIGGER usage_content_subscription_generation_state_insert;
--> statement-breakpoint
CREATE TABLE subscriptions_next (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL,
 inputs TEXT NOT NULL CHECK(json_valid(inputs)),
 target TEXT NOT NULL CHECK(target IN ('clash-meta','sing-box','surge')),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 token_hash TEXT NOT NULL UNIQUE,
 sealed_token TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 template_recipe_id TEXT REFERENCES recipes(id),
 template_version INTEGER CHECK(template_version IS NULL OR template_version BETWEEN 1 AND 9007199254740991),
 record TEXT CHECK(record IS NULL OR json_valid(record)),
 default_link_label TEXT NOT NULL DEFAULT '' CHECK(length(default_link_label)<=80),
 default_link_status TEXT NOT NULL DEFAULT 'active' CHECK(default_link_status IN ('active','paused')),
 default_link_last_download_at INTEGER,
 base_node_count INTEGER CHECK(base_node_count IS NULL OR (base_node_count>=1 AND base_node_count<=1000)),
 base_generated_at TEXT CHECK((base_node_count IS NULL AND base_generated_at IS NULL) OR (base_node_count IS NOT NULL AND base_generated_at IS NOT NULL)),
 script_recipe_id TEXT REFERENCES recipes(id),
 script_version INTEGER CHECK((script_recipe_id IS NULL AND script_version IS NULL) OR (script_recipe_id IS NOT NULL AND script_version IS NOT NULL AND script_version>0)),
 template_params TEXT CHECK(template_params IS NULL OR (template_recipe_id IS NOT NULL AND json_valid(template_params) AND json_type(template_params)='object')),
 script_params TEXT CHECK(script_params IS NULL OR (script_recipe_id IS NOT NULL AND json_valid(script_params) AND json_type(script_params)='object'))
);
--> statement-breakpoint
INSERT INTO subscriptions_next (id,owner_id,name,inputs,target,status,revision,token_hash,sealed_token,created_at,updated_at,template_recipe_id,template_version,record,default_link_label,default_link_status,default_link_last_download_at,base_node_count,base_generated_at,script_recipe_id,script_version,template_params,script_params) SELECT id,owner_id,name,inputs,target,status,revision,token_hash,sealed_token,created_at,updated_at,template_recipe_id,template_version,record,default_link_label,default_link_status,default_link_last_download_at,base_node_count,base_generated_at,script_recipe_id,script_version,template_params,script_params FROM subscriptions;
--> statement-breakpoint
DROP TRIGGER recipe_versions_immutable_delete;
--> statement-breakpoint
DROP TABLE subscriptions;
--> statement-breakpoint
ALTER TABLE subscriptions_next RENAME TO subscriptions;
--> statement-breakpoint
CREATE TRIGGER recipe_versions_immutable_delete BEFORE DELETE ON recipe_versions
WHEN NOT EXISTS(SELECT 1 FROM recipe_deletion_guards g WHERE g.recipe_id=OLD.recipe_id)
OR EXISTS(SELECT 1 FROM subscriptions s WHERE (s.template_recipe_id=OLD.recipe_id AND s.template_version=OLD.version) OR (s.script_recipe_id=OLD.recipe_id AND s.script_version=OLD.version))
OR EXISTS(SELECT 1 FROM recipe_shares s WHERE s.recipe_id=OLD.recipe_id AND s.published_version=OLD.version)
BEGIN SELECT RAISE(ABORT,'recipe_version_immutable'); END;
--> statement-breakpoint
CREATE INDEX subscriptions_owner ON subscriptions(owner_id,id);
--> statement-breakpoint
CREATE TRIGGER subscription_template_insert BEFORE INSERT ON subscriptions
WHEN (NEW.template_recipe_id IS NULL)!=(NEW.template_version IS NULL) OR (NEW.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=NEW.template_recipe_id AND r.owner_id=NEW.owner_id AND v.version=NEW.template_version))
BEGIN SELECT RAISE(ABORT,'subscription_template_invalid'); END;
--> statement-breakpoint
CREATE TRIGGER subscription_template_update BEFORE UPDATE OF template_recipe_id,template_version,owner_id ON subscriptions
WHEN (NEW.template_recipe_id IS NULL)!=(NEW.template_version IS NULL) OR (NEW.template_recipe_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM recipes r JOIN recipe_versions v ON v.recipe_id=r.id WHERE r.id=NEW.template_recipe_id AND r.owner_id=NEW.owner_id AND v.version=NEW.template_version))
BEGIN SELECT RAISE(ABORT,'subscription_template_invalid'); END;
--> statement-breakpoint
INSERT INTO subscription_links SELECT * FROM subscription_links_target_backup;
--> statement-breakpoint
INSERT INTO subscription_history SELECT * FROM subscription_history_target_backup;
--> statement-breakpoint
INSERT INTO subscription_generation_state SELECT * FROM subscription_generation_state_target_backup;
--> statement-breakpoint
INSERT INTO subscription_generations SELECT * FROM subscription_generations_target_backup;
--> statement-breakpoint
INSERT INTO subscription_generation_requests SELECT * FROM subscription_generation_requests_target_backup;
--> statement-breakpoint
DROP TABLE subscription_links_target_backup;
--> statement-breakpoint
DROP TABLE subscription_history_target_backup;
--> statement-breakpoint
DROP TABLE subscription_generation_state_target_backup;
--> statement-breakpoint
DROP TABLE subscription_generations_target_backup;
--> statement-breakpoint
DROP TABLE subscription_generation_requests_target_backup;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_generation_state_insert AFTER INSERT ON subscription_generation_state
WHEN (COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_history_insert AFTER INSERT ON subscription_history
WHEN (COALESCE(length(CAST(NEW.spec_ciphertext AS BLOB)),0)+COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TABLE subscription_target_migration_guard (violations INTEGER NOT NULL CHECK(violations=0));
--> statement-breakpoint
INSERT INTO subscription_target_migration_guard SELECT COUNT(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE subscription_target_migration_guard;
--> statement-breakpoint
PRAGMA defer_foreign_keys=OFF;
