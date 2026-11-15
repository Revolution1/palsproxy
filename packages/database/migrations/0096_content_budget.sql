CREATE VIEW usage_content_totals AS SELECT SUM(bytes) AS bytes FROM (SELECT COALESCE(SUM(COALESCE(length(CAST(sealed_nodes AS BLOB)),0)),0) AS bytes FROM source_snapshots UNION ALL SELECT COALESCE(SUM(COALESCE(length(CAST(content_ciphertext AS BLOB)),0)),0) AS bytes FROM recipe_versions UNION ALL SELECT COALESCE(SUM(COALESCE(length(CAST(output_ciphertext AS BLOB)),0)),0) AS bytes FROM subscription_generation_state UNION ALL SELECT COALESCE(SUM(COALESCE(length(CAST(spec_ciphertext AS BLOB)),0)+COALESCE(length(CAST(output_ciphertext AS BLOB)),0)),0) AS bytes FROM subscription_history);
--> statement-breakpoint
CREATE TRIGGER usage_content_source_snapshots_insert AFTER INSERT ON source_snapshots
WHEN (COALESCE(length(CAST(NEW.sealed_nodes AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_source_snapshots_update AFTER UPDATE ON source_snapshots
WHEN ((COALESCE(length(CAST(NEW.sealed_nodes AS BLOB)),0))-(COALESCE(length(CAST(OLD.sealed_nodes AS BLOB)),0)))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_recipe_versions_insert AFTER INSERT ON recipe_versions
WHEN (COALESCE(length(CAST(NEW.content_ciphertext AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_recipe_versions_update AFTER UPDATE ON recipe_versions
WHEN ((COALESCE(length(CAST(NEW.content_ciphertext AS BLOB)),0))-(COALESCE(length(CAST(OLD.content_ciphertext AS BLOB)),0)))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_generation_state_insert AFTER INSERT ON subscription_generation_state
WHEN (COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_generation_state_update AFTER UPDATE ON subscription_generation_state
WHEN ((COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))-(COALESCE(length(CAST(OLD.output_ciphertext AS BLOB)),0)))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_history_insert AFTER INSERT ON subscription_history
WHEN (COALESCE(length(CAST(NEW.spec_ciphertext AS BLOB)),0)+COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
--> statement-breakpoint
CREATE TRIGGER usage_content_subscription_history_update AFTER UPDATE ON subscription_history
WHEN ((COALESCE(length(CAST(NEW.spec_ciphertext AS BLOB)),0)+COALESCE(length(CAST(NEW.output_ciphertext AS BLOB)),0))-(COALESCE(length(CAST(OLD.spec_ciphertext AS BLOB)),0)+COALESCE(length(CAST(OLD.output_ciphertext AS BLOB)),0)))>0 AND (SELECT bytes FROM usage_content_totals)>(SELECT content_bytes FROM usage_policy WHERE id=1)
BEGIN SELECT RAISE(ABORT,'usage_content_limit'); END;
