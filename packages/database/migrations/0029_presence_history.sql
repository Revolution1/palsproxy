-- Aggregate observations only: no member identities or IP addresses in history.
CREATE TABLE machine_presence_history (
 machine_id TEXT NOT NULL REFERENCES machines(id),
 boot_id TEXT NOT NULL,
 sequence INTEGER NOT NULL,
 applied_revision INTEGER NOT NULL,
 sampled_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 online_members INTEGER NOT NULL CHECK(online_members>=0),
 node_counts TEXT NOT NULL CHECK(json_valid(node_counts)),
 coverage TEXT NOT NULL CHECK(coverage='core_excludes_loopback'),
 PRIMARY KEY(machine_id,boot_id,sequence)
);
CREATE INDEX machine_presence_history_time ON machine_presence_history(machine_id,sampled_at);
