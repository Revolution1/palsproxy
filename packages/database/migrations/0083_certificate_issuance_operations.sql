CREATE TABLE certificate_issuance_operations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_challenge_operations(request_id),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','issued')),
 receipt_json TEXT CHECK(receipt_json IS NULL OR json_valid(receipt_json)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state='issued')=(receipt_json IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER certificate_issuance_initial BEFORE INSERT ON certificate_issuance_operations
WHEN NEW.state<>'prepared' OR NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=NEW.request_id AND h.state='authorization_valid')
BEGIN SELECT RAISE(ABORT,'issuance requires original verified authorization'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_issuance_immutable BEFORE UPDATE ON certificate_issuance_operations
WHEN NEW.request_id<>OLD.request_id OR NEW.created_at<>OLD.created_at
 OR (OLD.receipt_json IS NOT NULL AND NEW.receipt_json IS NOT OLD.receipt_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state='submitted') OR (OLD.state='submitted' AND NEW.state='issued')))
BEGIN SELECT RAISE(ABORT,'issuance intent and result are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_issuance_preserve BEFORE DELETE ON certificate_issuance_operations
BEGIN SELECT RAISE(ABORT,'issuance history is retained'); END;
