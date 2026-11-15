-- Native executor journal; separate from the authorized business dispatch claim.
-- Its row must exist BEFORE newOrder can leave the Worker.
CREATE TABLE certificate_native_orders (
 request_id TEXT PRIMARY KEY REFERENCES certificate_orders(request_id),
 claim_id TEXT NOT NULL UNIQUE,
 input_sha256 TEXT NOT NULL CHECK(length(input_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('submitted','order_known')),
 order_url TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state='submitted' AND order_url IS NULL) OR (state='order_known' AND order_url IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER certificate_native_orders_initial BEFORE INSERT ON certificate_native_orders
WHEN NEW.state<>'submitted' OR NOT EXISTS(
 SELECT 1 FROM certificate_orders o WHERE o.request_id=NEW.request_id
 AND o.claim_id=NEW.claim_id AND o.state='submitted'
)
BEGIN SELECT RAISE(ABORT,'native ACME requires original dispatch claim'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_orders_immutable BEFORE UPDATE ON certificate_native_orders
WHEN NEW.request_id<>OLD.request_id OR NEW.claim_id<>OLD.claim_id
 OR NEW.input_sha256<>OLD.input_sha256 OR NEW.created_at<>OLD.created_at
 OR (OLD.state='order_known' AND NEW.state<>'order_known')
 OR (OLD.order_url IS NOT NULL AND NEW.order_url IS NOT OLD.order_url)
BEGIN SELECT RAISE(ABORT,'native ACME intent is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_native_orders_preserve BEFORE DELETE ON certificate_native_orders
BEGIN SELECT RAISE(ABORT,'native ACME order history is retained'); END;
