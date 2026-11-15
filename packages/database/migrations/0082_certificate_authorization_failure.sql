-- Preserve all existing challenge facts while adding an explicit failed outcome.
CREATE TABLE certificate_challenge_operations_next (
 request_id TEXT PRIMARY KEY REFERENCES certificate_dns_preparations(request_id),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','accepted','authorization_valid','authorization_failed')),
 acceptance_state TEXT CHECK(acceptance_state IN ('submitted','pending','processing','valid')),
 authorization_receipt_json TEXT CHECK(authorization_receipt_json IS NULL OR json_valid(authorization_receipt_json)),
 failure_receipt_json TEXT CHECK(failure_receipt_json IS NULL OR json_valid(failure_receipt_json)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state='prepared' AND acceptance_state IS NULL) OR (state='submitted' AND acceptance_state='submitted') OR (state='accepted' AND acceptance_state IN ('pending','processing','valid')) OR state IN ('authorization_valid','authorization_failed')),
 CHECK((state='authorization_valid')=(authorization_receipt_json IS NOT NULL)),
 CHECK((state='authorization_failed')=(failure_receipt_json IS NOT NULL))
);

--> statement-breakpoint
INSERT INTO certificate_challenge_operations_next(request_id,state,acceptance_state,authorization_receipt_json,created_at,updated_at) SELECT request_id,state,acceptance_state,authorization_receipt_json,created_at,updated_at FROM certificate_challenge_operations;
--> statement-breakpoint
DROP TRIGGER certificate_txt_challenge_hold;
--> statement-breakpoint
DROP TABLE certificate_challenge_operations;
--> statement-breakpoint
ALTER TABLE certificate_challenge_operations_next RENAME TO certificate_challenge_operations;
--> statement-breakpoint

CREATE TRIGGER certificate_challenge_initial BEFORE INSERT ON certificate_challenge_operations
WHEN NEW.state<>'prepared' OR NOT EXISTS(
 SELECT 1 FROM certificate_dns_preparations r WHERE r.request_id=NEW.request_id AND (json_extract(r.receipt_json,'$.proof.authorization_state')='valid'
 OR EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.request_id AND x.state IN ('present','not_required'))))
BEGIN SELECT RAISE(ABORT,'certificate challenge requires retained DNS evidence'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_challenge_immutable BEFORE UPDATE ON certificate_challenge_operations
WHEN NEW.request_id<>OLD.request_id OR NEW.created_at<>OLD.created_at
 OR (OLD.authorization_receipt_json IS NOT NULL AND NEW.authorization_receipt_json IS NOT OLD.authorization_receipt_json)
 OR (OLD.failure_receipt_json IS NOT NULL AND NEW.failure_receipt_json IS NOT OLD.failure_receipt_json)
 OR (NEW.state<>OLD.state AND NOT ((OLD.state='prepared' AND NEW.state IN ('submitted','authorization_valid','authorization_failed')) OR (OLD.state='submitted' AND NEW.state IN ('accepted','authorization_valid','authorization_failed')) OR (OLD.state='accepted' AND NEW.state IN ('authorization_valid','authorization_failed'))))
 OR (NEW.state='submitted' AND NOT EXISTS(SELECT 1 FROM certificate_txt_operations x WHERE x.request_id=NEW.request_id AND x.state='present'))
BEGIN SELECT RAISE(ABORT,'certificate challenge intent and transitions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_challenge_preserve BEFORE DELETE ON certificate_challenge_operations
BEGIN SELECT RAISE(ABORT,'certificate challenge history is retained'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_txt_challenge_hold BEFORE UPDATE OF state ON certificate_txt_operations
WHEN NEW.state='cleanup_submitting' AND OLD.state<>'cleanup_submitting' AND EXISTS(
 SELECT 1 FROM certificate_challenge_operations h WHERE h.request_id=OLD.request_id AND h.state IN ('submitted','accepted'))
BEGIN SELECT RAISE(ABORT,'certificate challenge still requires TXT'); END;
