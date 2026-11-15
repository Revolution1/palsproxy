-- Existing rows retain unknown issuer identity; never guess a dispatch target.
ALTER TABLE certificate_orders ADD COLUMN issuer_origin TEXT;
--> statement-breakpoint
ALTER TABLE certificate_orders ADD COLUMN issuer_id TEXT;
--> statement-breakpoint
CREATE TRIGGER certificate_order_issuer_insert BEFORE INSERT ON certificate_orders
WHEN NEW.issuer_origin IS NULL OR NEW.issuer_id IS NULL
BEGIN SELECT RAISE(ABORT,'certificate issuer binding required'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_order_issuer_update BEFORE UPDATE ON certificate_orders
WHEN (NEW.issuer_origin IS NULL)<>(NEW.issuer_id IS NULL)
 OR (OLD.issuer_origin IS NOT NULL AND (NEW.issuer_origin IS NOT OLD.issuer_origin OR NEW.issuer_id IS NOT OLD.issuer_id))
 OR (OLD.issuer_origin IS NULL AND OLD.state<>'prepared' AND (NEW.issuer_origin IS NOT NULL OR NEW.issuer_id IS NOT NULL))
 OR (OLD.state='prepared' AND NEW.state='submitted' AND NEW.issuer_origin IS NULL)
BEGIN SELECT RAISE(ABORT,'certificate issuer binding is immutable'); END;
