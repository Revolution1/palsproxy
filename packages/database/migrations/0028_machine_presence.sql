CREATE TABLE machine_presence (
 machine_id TEXT PRIMARY KEY REFERENCES machines(id),
 boot_id TEXT NOT NULL, sequence INTEGER NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 received_at TEXT NOT NULL
);
