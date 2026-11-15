CREATE TABLE dns_operations (
 id TEXT PRIMARY KEY,
 node_id TEXT NOT NULL REFERENCES node_instances(id),
 machine_id TEXT NOT NULL REFERENCES machines(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 connection_revision INTEGER NOT NULL CHECK(connection_revision>0),
 node_revision INTEGER NOT NULL CHECK(node_revision>0),
 preview_id TEXT NOT NULL UNIQUE,
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 preview TEXT NOT NULL CHECK(json_valid(preview)),
 intent TEXT NOT NULL CHECK(json_valid(intent)),
 authority_fingerprint TEXT NOT NULL,
 records_fingerprint TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('prepared','submitting','unconfirmed','conflict','confirmed','cancelled')),
 revision INTEGER NOT NULL CHECK(revision>0),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX dns_operations_domain_lock ON dns_operations(zone_id,name) WHERE state NOT IN ('confirmed','cancelled');
--> statement-breakpoint
CREATE UNIQUE INDEX dns_operations_node_lock ON dns_operations(node_id) WHERE state NOT IN ('confirmed','cancelled');
--> statement-breakpoint
CREATE TABLE node_domain_bindings (
 node_id TEXT PRIMARY KEY REFERENCES node_instances(id),
 operation_id TEXT NOT NULL UNIQUE REFERENCES dns_operations(id),
 owner_id TEXT NOT NULL REFERENCES members(id),
 connection_id TEXT NOT NULL REFERENCES dns_connections(id),
 zone_id TEXT NOT NULL,
 name TEXT NOT NULL,
 records TEXT NOT NULL CHECK(json_valid(records) AND json_type(records)='array'),
 revision INTEGER NOT NULL CHECK(revision>0),
 created_at INTEGER NOT NULL,
 UNIQUE(zone_id,name)
);
--> statement-breakpoint
CREATE TRIGGER dns_operations_transition BEFORE UPDATE ON dns_operations BEGIN
 SELECT CASE WHEN NEW.id<>OLD.id OR NEW.node_id<>OLD.node_id OR NEW.machine_id<>OLD.machine_id OR NEW.owner_id<>OLD.owner_id OR NEW.connection_id<>OLD.connection_id OR NEW.connection_revision<>OLD.connection_revision OR NEW.node_revision<>OLD.node_revision OR NEW.preview_id<>OLD.preview_id OR NEW.zone_id<>OLD.zone_id OR NEW.name<>OLD.name OR NEW.preview<>OLD.preview OR NEW.intent<>OLD.intent OR NEW.authority_fingerprint<>OLD.authority_fingerprint OR NEW.records_fingerprint<>OLD.records_fingerprint OR NEW.expires_at<>OLD.expires_at OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 THEN RAISE(ABORT,'immutable DNS operation intent') END;
 SELECT CASE WHEN NOT ((OLD.state='prepared' AND NEW.state IN ('submitting','cancelled')) OR (OLD.state IN ('submitting','unconfirmed','conflict') AND NEW.state IN ('unconfirmed','conflict','confirmed'))) THEN RAISE(ABORT,'invalid DNS operation transition') END;
END;
