ALTER TABLE subscription_history ADD COLUMN output_ciphertext TEXT;
--> statement-breakpoint
ALTER TABLE subscription_history ADD COLUMN node_changes TEXT CHECK(node_changes IS NULL OR json_valid(node_changes));
