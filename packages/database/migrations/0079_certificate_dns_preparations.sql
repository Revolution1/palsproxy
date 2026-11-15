-- Original DNS-01 intent. Keeping it immutable preserves exact cleanup identity.
-- This row alone does not authorize any provider mutation or challenge acceptance.
CREATE TABLE certificate_dns_preparations (
 request_id TEXT PRIMARY KEY REFERENCES certificate_orders(request_id),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER certificate_dns_preparations_immutable BEFORE UPDATE ON certificate_dns_preparations
WHEN NEW.request_id<>OLD.request_id OR NEW.receipt_json<>OLD.receipt_json OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'certificate DNS preparation is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_dns_preparations_preserve BEFORE DELETE ON certificate_dns_preparations
BEGIN SELECT RAISE(ABORT,'certificate DNS preparation is retained'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_dns_preparations_initial BEFORE INSERT ON certificate_dns_preparations
WHEN NOT EXISTS (
 SELECT 1 FROM certificate_orders o JOIN certificate_tasks c ON c.id=o.request_id
 WHERE o.request_id=NEW.request_id AND o.state='order_known' AND c.state='csr_ready'
 AND json_extract(NEW.receipt_json,'$.request_id')=o.request_id
 AND json_extract(NEW.receipt_json,'$.claim_id')=o.claim_id
 AND json_extract(NEW.receipt_json,'$.issuer_id')=o.issuer_id
 AND json_extract(NEW.receipt_json,'$.issuer_origin')=o.issuer_origin
 AND json_extract(NEW.receipt_json,'$.account_url')=o.account_url
 AND json_extract(NEW.receipt_json,'$.account_key_sha256')=o.account_key_sha256
 AND json_extract(NEW.receipt_json,'$.csr_sha256')=o.csr_sha256
 AND json_extract(NEW.receipt_json,'$.order_url')=o.order_url
 AND json_extract(NEW.receipt_json,'$.proof.request_id')=c.id
 AND json_extract(NEW.receipt_json,'$.proof.machine_id')=c.machine_id
 AND json_extract(NEW.receipt_json,'$.proof.node_id')=c.node_id
 AND json_extract(NEW.receipt_json,'$.proof.node_revision')=c.node_revision
 AND json_extract(NEW.receipt_json,'$.proof.server_name')=c.server_name
 AND json_extract(NEW.receipt_json,'$.proof.order_url')=o.order_url
)
BEGIN SELECT RAISE(ABORT,'certificate DNS preparation requires original order'); END;
