-- Internal identity evidence; never exposed or delivered until complete trust validation.
CREATE TABLE certificate_native_admissions (
 request_id TEXT PRIMARY KEY REFERENCES certificate_native_orders(request_id),
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 trust_sha256 TEXT NOT NULL CHECK(length(trust_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('identity_checked','verified')),
 anchor_index INTEGER NOT NULL DEFAULT 0 CHECK(anchor_index BETWEEN 0 AND 5),
 candidate_json TEXT NOT NULL CHECK(json_valid(candidate_json)),
 valid_until INTEGER,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state='identity_checked' AND valid_until IS NULL) OR (state='verified' AND valid_until IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER certificate_native_admissions_initial BEFORE INSERT ON certificate_native_admissions
WHEN NEW.state<>'identity_checked' OR NOT EXISTS(
 SELECT 1 FROM certificate_native_actions a JOIN certificate_native_orders o ON o.request_id=a.request_id
 WHERE a.request_id=NEW.request_id AND a.kind='issuance' AND a.input_sha256=NEW.input_sha256
 AND json_extract(a.receipt_json,'$.issuance_state')='submitted' AND o.state='order_known'
 AND o.order_url=json_extract(NEW.candidate_json,'$.order_url')
 AND NEW.request_id=json_extract(NEW.candidate_json,'$.request_id'))
BEGIN SELECT RAISE(ABORT,'native certificate identity requires original issuance claim'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_admissions_immutable BEFORE UPDATE ON certificate_native_admissions
WHEN NEW.request_id<>OLD.request_id OR NEW.input_sha256<>OLD.input_sha256 OR NEW.trust_sha256<>OLD.trust_sha256
 OR NEW.candidate_json<>OLD.candidate_json OR NEW.created_at<>OLD.created_at OR OLD.state='verified'
 OR NOT ((NEW.state='verified' AND NEW.valid_until IS NOT NULL AND NEW.anchor_index=OLD.anchor_index)
 OR (NEW.state='identity_checked' AND NEW.valid_until IS NULL AND NEW.anchor_index=OLD.anchor_index+1))
BEGIN SELECT RAISE(ABORT,'native certificate admission is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_admissions_preserve BEFORE DELETE ON certificate_native_admissions
BEGIN SELECT RAISE(ABORT,'native certificate admission history is retained'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_issuance_requires_admission BEFORE UPDATE OF receipt_json ON certificate_native_actions
WHEN NEW.kind='issuance' AND json_extract(NEW.receipt_json,'$.issuance_state')='issued'
 AND NOT EXISTS(SELECT 1 FROM certificate_native_admissions c WHERE c.request_id=NEW.request_id AND c.state='verified'
 AND c.input_sha256=NEW.input_sha256 AND c.valid_until>unixepoch()*1000
 AND c.candidate_json=json_extract(NEW.receipt_json,'$.certificate'))
BEGIN SELECT RAISE(ABORT,'native certificate requires verified original admission'); END;
