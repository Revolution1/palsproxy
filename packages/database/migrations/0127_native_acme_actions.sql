-- Journal the irreversible native challenge/finalize submission before CA IO.
CREATE TABLE certificate_native_actions (
 request_id TEXT NOT NULL REFERENCES certificate_native_orders(request_id),
 kind TEXT NOT NULL CHECK(kind IN ('challenge','issuance')),
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(request_id,kind)
);
--> statement-breakpoint
CREATE TRIGGER certificate_native_actions_initial BEFORE INSERT ON certificate_native_actions
WHEN NOT EXISTS(SELECT 1 FROM certificate_native_orders o WHERE o.request_id=NEW.request_id AND o.state='order_known')
 OR (NEW.kind='challenge' AND (json_extract(NEW.receipt_json,'$.acceptance_state') IS NOT 'submitted'
 OR NOT EXISTS(SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=NEW.request_id AND h.state='submitted')))
 OR (NEW.kind='issuance' AND (json_extract(NEW.receipt_json,'$.issuance_state') IS NOT 'submitted'
 OR NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=NEW.request_id AND i.state='submitted')))
BEGIN SELECT RAISE(ABORT,'native ACME action requires submitted business claim'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_actions_immutable BEFORE UPDATE ON certificate_native_actions
WHEN NEW.request_id<>OLD.request_id OR NEW.kind<>OLD.kind OR NEW.input_sha256<>OLD.input_sha256 OR NEW.created_at<>OLD.created_at
 OR (NEW.receipt_json<>OLD.receipt_json AND
 CASE OLD.kind WHEN 'challenge' THEN json_extract(OLD.receipt_json,'$.acceptance_state') ELSE json_extract(OLD.receipt_json,'$.issuance_state') END <> 'submitted')
BEGIN SELECT RAISE(ABORT,'native ACME action intent and result are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_actions_preserve BEFORE DELETE ON certificate_native_actions
BEGIN SELECT RAISE(ABORT,'native ACME action history is retained'); END;
