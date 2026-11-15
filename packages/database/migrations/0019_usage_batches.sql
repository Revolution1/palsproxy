CREATE TABLE node_usage_epochs (
 machine_id TEXT NOT NULL,
 node_id TEXT NOT NULL,
 epoch TEXT NOT NULL,
 revision INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(machine_id,node_id,epoch),
 FOREIGN KEY(node_id,machine_id) REFERENCES node_instances(id,machine_id),
 FOREIGN KEY(node_id,revision) REFERENCES node_config_versions(node_id,revision)
) WITHOUT ROWID;
CREATE TABLE node_usage_batches (
 machine_id TEXT NOT NULL,
 batch_id TEXT NOT NULL,
 node_id TEXT NOT NULL,
 epoch TEXT NOT NULL,
 payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 sampled_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 PRIMARY KEY(machine_id,batch_id),
 FOREIGN KEY(machine_id,node_id,epoch) REFERENCES node_usage_epochs(machine_id,node_id,epoch)
);


CREATE TABLE node_usage_counters (
 machine_id TEXT NOT NULL, node_id TEXT NOT NULL, epoch TEXT NOT NULL,
 member_id TEXT NOT NULL REFERENCES members(id),
 sampled_at TEXT NOT NULL,
 upload_bytes TEXT NOT NULL, download_bytes TEXT NOT NULL,
 PRIMARY KEY(machine_id,node_id,epoch,member_id),
 FOREIGN KEY(machine_id,node_id,epoch) REFERENCES node_usage_epochs(machine_id,node_id,epoch)
);
CREATE TABLE node_usage_deltas (
 machine_id TEXT NOT NULL, batch_id TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES members(id),
 upload_bytes TEXT NOT NULL, download_bytes TEXT NOT NULL,
 PRIMARY KEY(machine_id,batch_id,member_id),
 FOREIGN KEY(machine_id,batch_id) REFERENCES node_usage_batches(machine_id,batch_id)
);
