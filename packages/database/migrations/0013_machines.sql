CREATE TABLE machines (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 enrollment_state TEXT NOT NULL DEFAULT 'pending' CHECK(enrollment_state IN ('pending','paired','revoked')),
 desired_revision INTEGER NOT NULL DEFAULT 0 CHECK(desired_revision>=0),
 created_at TEXT NOT NULL
);
CREATE INDEX machines_owner ON machines(owner_id,id);
CREATE TABLE machine_enrollments (
 id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 consumed_at INTEGER,
 revoked_at INTEGER
);
CREATE INDEX machine_enrollments_machine ON machine_enrollments(machine_id);
CREATE TABLE machine_credentials (
 id TEXT PRIMARY KEY,
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL,
 revoked_at INTEGER
);
CREATE UNIQUE INDEX machine_one_active_credential ON machine_credentials(machine_id) WHERE revoked_at IS NULL;
CREATE TABLE machine_heartbeat_sequences (
 machine_id TEXT NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
 boot_id TEXT NOT NULL,
 last_sequence INTEGER NOT NULL CHECK(last_sequence>0 AND last_sequence<=9007199254740991),
 last_received_at TEXT NOT NULL,
 PRIMARY KEY(machine_id,boot_id)
);
