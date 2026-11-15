-- Normalize fractional seconds without floating-point time conversion.
ALTER TABLE node_usage_batches ADD COLUMN sample_order TEXT GENERATED ALWAYS AS (substr(sampled_at,1,19)||'.'||substr((CASE WHEN substr(sampled_at,20,1)='.' THEN substr(sampled_at,21,length(sampled_at)-21) ELSE '' END)||'000000000',1,9)||'Z') VIRTUAL;
--> statement-breakpoint
CREATE INDEX node_usage_samples ON node_usage_batches(machine_id,node_id,sample_order,batch_id);
--> statement-breakpoint
CREATE INDEX usage_packed_head ON node_usage_batches(machine_id,node_id,epoch,sample_order,batch_id) WHERE delta_payload IS NOT NULL;
--> statement-breakpoint
CREATE VIEW node_usage_current_counters AS
 SELECT e.machine_id,e.node_id,e.epoch,json_extract(j.value,'$.member_id') AS member_id,b.sample_order AS sampled_at,json_extract(j.value,'$.upload_bytes') AS upload_bytes,json_extract(j.value,'$.download_bytes') AS download_bytes
 FROM node_usage_epochs e JOIN node_usage_batches b ON b.machine_id=e.machine_id AND b.batch_id=(SELECT batch_id FROM node_usage_batches WHERE machine_id=e.machine_id AND node_id=e.node_id AND epoch=e.epoch AND delta_payload IS NOT NULL ORDER BY sample_order DESC,batch_id DESC LIMIT 1),json_each(b.payload,'$.members') j;
--> statement-breakpoint
DROP TABLE node_usage_counters;

--> statement-breakpoint
DROP TABLE node_usage_deltas;
--> statement-breakpoint
DROP TABLE machine_resource_history;
--> statement-breakpoint
DROP TABLE machine_heartbeat_sequences;

--> statement-breakpoint
CREATE TRIGGER usage_receipt_immutable BEFORE UPDATE OF machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at ON node_usage_batches BEGIN SELECT RAISE(ABORT,'immutable usage receipt'); END;
