CREATE TABLE certificate_txt_operations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_dns_preparations(request_id),
 zone_id TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('prepared','submitting','present','cleanup_submitting','cleaned','not_required')),
 record_json TEXT CHECK(record_json IS NULL OR json_valid(record_json)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state IN ('prepared','submitting','not_required') AND record_json IS NULL) OR (state IN ('present','cleanup_submitting','cleaned') AND record_json IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER certificate_txt_initial BEFORE INSERT ON certificate_txt_operations
WHEN NEW.state<>'prepared' OR NOT EXISTS(
 SELECT 1 FROM certificate_dns_preparations r JOIN certificate_tasks c ON c.id=r.request_id JOIN dns_connections d ON d.id=c.connection_id
 WHERE r.request_id=NEW.request_id AND d.zone_id=NEW.zone_id AND json_extract(r.receipt_json,'$.proof.authorization_state')='pending'
)
BEGIN SELECT RAISE(ABORT,'certificate TXT requires original pending proof'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_txt_immutable BEFORE UPDATE ON certificate_txt_operations
WHEN NEW.request_id<>OLD.request_id OR NEW.zone_id<>OLD.zone_id OR NEW.created_at<>OLD.created_at
 OR (OLD.record_json IS NOT NULL AND NEW.record_json IS NOT OLD.record_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state IN ('submitting','not_required')) OR (OLD.state='submitting' AND NEW.state='present') OR (OLD.state='present' AND NEW.state='cleanup_submitting') OR (OLD.state='cleanup_submitting' AND NEW.state='cleaned')))
BEGIN SELECT RAISE(ABORT,'certificate TXT intent and transitions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_txt_preserve BEFORE DELETE ON certificate_txt_operations
BEGIN SELECT RAISE(ABORT,'certificate TXT history is retained'); END;
