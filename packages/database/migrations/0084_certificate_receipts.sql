CREATE TABLE certificate_receipts (
 request_id TEXT PRIMARY KEY REFERENCES certificate_issuance_operations(request_id),
 csr_sha256 TEXT NOT NULL CHECK(length(csr_sha256)=64),
 fingerprint_sha256 TEXT NOT NULL CHECK(length(fingerprint_sha256)=64),
 received_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER certificate_receipt_initial BEFORE INSERT ON certificate_receipts
WHEN NOT EXISTS(SELECT 1 FROM certificate_issuance_operations i WHERE i.request_id=NEW.request_id AND i.state='issued' AND json_extract(i.receipt_json,'$.certificate.csr_sha256')=NEW.csr_sha256 AND json_extract(i.receipt_json,'$.certificate.fingerprint_sha256')=NEW.fingerprint_sha256)
BEGIN SELECT RAISE(ABORT,'certificate receipt requires original issued result'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_receipt_immutable BEFORE UPDATE ON certificate_receipts
WHEN NEW.request_id<>OLD.request_id OR NEW.csr_sha256<>OLD.csr_sha256 OR NEW.fingerprint_sha256<>OLD.fingerprint_sha256 OR NEW.received_at<>OLD.received_at
BEGIN SELECT RAISE(ABORT,'certificate receipt is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_receipt_preserve BEFORE DELETE ON certificate_receipts
BEGIN SELECT RAISE(ABORT,'certificate receipt history is retained'); END;
