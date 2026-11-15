-- Internal issuance ledger. No executor or automatic external request is enabled.
CREATE TABLE certificate_orders (
 request_id TEXT PRIMARY KEY REFERENCES certificate_tasks(id),
 account_url TEXT NOT NULL,
 account_key_sha256 TEXT NOT NULL CHECK(length(account_key_sha256)=64),
 csr_sha256 TEXT NOT NULL CHECK(length(csr_sha256)=64),
 state TEXT NOT NULL CHECK(state IN ('prepared','submitted','order_known')),
 claim_id TEXT UNIQUE,
 order_url TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK((state='prepared' AND claim_id IS NULL AND order_url IS NULL)
 OR (state='submitted' AND claim_id IS NOT NULL AND order_url IS NULL)
 OR (state='order_known' AND claim_id IS NOT NULL AND order_url IS NOT NULL))
);
--> statement-breakpoint
CREATE TRIGGER certificate_orders_immutable BEFORE UPDATE ON certificate_orders
WHEN NEW.request_id<>OLD.request_id OR NEW.account_url<>OLD.account_url OR NEW.account_key_sha256<>OLD.account_key_sha256 OR NEW.csr_sha256<>OLD.csr_sha256 OR NEW.created_at<>OLD.created_at
 OR (OLD.claim_id IS NOT NULL AND NEW.claim_id IS NOT OLD.claim_id)
 OR (OLD.order_url IS NOT NULL AND NEW.order_url IS NOT OLD.order_url)
 OR (OLD.state='prepared' AND NEW.state NOT IN ('prepared','submitted'))
 OR (OLD.state='submitted' AND NEW.state='prepared') OR (OLD.state='order_known' AND NEW.state<>'order_known')
BEGIN SELECT RAISE(ABORT,'certificate order intent is immutable'); END;
--> statement-breakpoint
-- Do not release name/node reservations while an external order can exist.
CREATE TRIGGER certificate_task_pending_order BEFORE UPDATE OF state ON certificate_tasks
WHEN NEW.state='cancelled' AND OLD.state<>'cancelled' AND EXISTS(SELECT 1 FROM certificate_orders o WHERE o.request_id=OLD.id AND o.state<>'prepared')
BEGIN SELECT RAISE(ABORT,'certificate order requires reconciliation'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_orders_preserve BEFORE DELETE ON certificate_orders
BEGIN SELECT RAISE(ABORT,'certificate order history is retained'); END;

--> statement-breakpoint
CREATE TRIGGER certificate_orders_initial BEFORE INSERT ON certificate_orders
WHEN NEW.state<>'prepared' OR NOT EXISTS(SELECT 1 FROM certificate_tasks c WHERE c.id=NEW.request_id AND c.state='csr_ready' AND c.csr_sha256=NEW.csr_sha256)
BEGIN SELECT RAISE(ABORT,'certificate order requires prepared CSR'); END;
