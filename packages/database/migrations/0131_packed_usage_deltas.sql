-- First-release receipt delta storage. No prior-layout reader is maintained.
ALTER TABLE node_usage_batches ADD COLUMN delta_payload TEXT CHECK(delta_payload IS NULL OR (json_valid(delta_payload) AND json_type(delta_payload)='array'));
--> statement-breakpoint
CREATE TRIGGER usage_delta_payload_immutable BEFORE UPDATE OF delta_payload ON node_usage_batches
WHEN NEW.delta_payload IS NOT OLD.delta_payload
BEGIN SELECT RAISE(ABORT,'immutable usage deltas'); END;
--> statement-breakpoint
CREATE VIEW node_usage_delta_observations AS
 SELECT b.machine_id,b.batch_id,json_extract(j.value,'$.member_id') AS member_id,json_extract(j.value,'$.upload_bytes') AS upload_bytes,json_extract(j.value,'$.download_bytes') AS download_bytes
 FROM node_usage_batches b,json_each(b.delta_payload) j;
