-- Internal groundwork: no public node management or usage endpoint yet.
CREATE TABLE node_instances (
 id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL REFERENCES machines(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 protocol TEXT NOT NULL CHECK(protocol='trojan'),
 archived_at TEXT,
 created_at TEXT NOT NULL,
 UNIQUE(id,machine_id)
);
--> statement-breakpoint
CREATE INDEX node_instances_machine ON node_instances(machine_id,id);
--> statement-breakpoint
CREATE TRIGGER node_machine_immutable BEFORE UPDATE OF machine_id ON node_instances
WHEN NEW.machine_id<>OLD.machine_id BEGIN SELECT RAISE(ABORT,'node machine is immutable'); END;
--> statement-breakpoint

CREATE TABLE node_config_versions (
 node_id TEXT NOT NULL,
 machine_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 config_ciphertext TEXT NOT NULL CHECK(length(config_ciphertext)>0),
 created_at TEXT NOT NULL,
 sealed INTEGER NOT NULL DEFAULT 0 CHECK(sealed IN (0,1)),
 PRIMARY KEY(node_id,revision),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id)
);
--> statement-breakpoint
CREATE INDEX node_versions_machine ON node_config_versions(machine_id,node_id,revision);
--> statement-breakpoint
CREATE TRIGGER node_version_insert_guard BEFORE INSERT ON node_config_versions
WHEN EXISTS(SELECT 1 FROM node_config_versions WHERE node_id=NEW.node_id AND revision=NEW.revision)
BEGIN SELECT RAISE(ABORT,'node version cannot be replaced'); END;
--> statement-breakpoint
CREATE TRIGGER node_version_update_guard BEFORE UPDATE ON node_config_versions
WHEN OLD.sealed=1 OR NEW.sealed<>1 OR NEW.node_id<>OLD.node_id
 OR NEW.machine_id<>OLD.machine_id OR NEW.revision<>OLD.revision
 OR NEW.config_ciphertext<>OLD.config_ciphertext OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'node version is immutable except sealing'); END;
--> statement-breakpoint
CREATE TRIGGER node_version_delete_guard BEFORE DELETE ON node_config_versions
BEGIN SELECT RAISE(ABORT,'node history must be retained'); END;
--> statement-breakpoint

CREATE TABLE node_version_members (
 node_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id),
 PRIMARY KEY(node_id,revision,member_id),
 FOREIGN KEY(node_id,revision) REFERENCES node_config_versions(node_id,revision)
);
--> statement-breakpoint
CREATE TRIGGER node_members_insert_guard BEFORE INSERT ON node_version_members
WHEN (SELECT sealed FROM node_config_versions WHERE node_id=NEW.node_id AND revision=NEW.revision)=1
BEGIN SELECT RAISE(ABORT,'sealed node membership is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER node_members_update_guard BEFORE UPDATE ON node_version_members
BEGIN SELECT RAISE(ABORT,'node membership history is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER node_members_delete_guard BEFORE DELETE ON node_version_members
BEGIN SELECT RAISE(ABORT,'node membership history must be retained'); END;
--> statement-breakpoint
