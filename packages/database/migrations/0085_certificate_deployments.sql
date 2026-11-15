-- Selection is durable intent, not proof that a listener has loaded it.
CREATE TABLE certificate_deployments (
 request_id TEXT PRIMARY KEY REFERENCES certificate_receipts(request_id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 desired_revision INTEGER NOT NULL CHECK(desired_revision>0),
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER certificate_deployment_original BEFORE INSERT ON certificate_deployments
WHEN NOT EXISTS(SELECT 1 FROM certificate_tasks t JOIN certificate_receipts r ON r.request_id=t.id WHERE t.id=NEW.request_id AND t.machine_id=NEW.machine_id AND t.node_id=NEW.node_id AND t.node_revision=NEW.node_revision)
BEGIN SELECT RAISE(ABORT,'deployment requires original received certificate'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_deployment_immutable BEFORE UPDATE ON certificate_deployments
WHEN NEW.request_id<>OLD.request_id OR NEW.machine_id<>OLD.machine_id OR NEW.node_id<>OLD.node_id OR NEW.node_revision<>OLD.node_revision OR NEW.desired_revision<>OLD.desired_revision OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'certificate deployment is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_deployment_preserve BEFORE DELETE ON certificate_deployments
BEGIN SELECT RAISE(ABORT,'certificate deployment history is retained'); END;
--> statement-breakpoint
CREATE TABLE node_certificate_selections (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 request_id TEXT NOT NULL UNIQUE REFERENCES certificate_deployments(request_id)
);
--> statement-breakpoint
CREATE TRIGGER certificate_selection_original BEFORE INSERT ON node_certificate_selections
WHEN NOT EXISTS(SELECT 1 FROM certificate_deployments d WHERE d.request_id=NEW.request_id AND d.node_id=NEW.node_id)
BEGIN SELECT RAISE(ABORT,'certificate selection requires matching node'); END;
--> statement-breakpoint
CREATE TRIGGER certificate_selection_update BEFORE UPDATE ON node_certificate_selections
WHEN NEW.node_id<>OLD.node_id OR NOT EXISTS(SELECT 1 FROM certificate_deployments d WHERE d.request_id=NEW.request_id AND d.node_id=NEW.node_id)
BEGIN SELECT RAISE(ABORT,'certificate selection requires matching node'); END;
