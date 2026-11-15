CREATE TABLE machine_resource_history (
 machine_id TEXT NOT NULL REFERENCES machines(id),
 boot_id TEXT NOT NULL,
 sequence INTEGER NOT NULL,
 sampled_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 resources TEXT NOT NULL CHECK(json_valid(resources)),
 PRIMARY KEY(machine_id,boot_id,sequence)
);
CREATE INDEX machine_resources_time ON machine_resource_history(machine_id,received_at);
CREATE INDEX machine_resources_retention ON machine_resource_history(received_at);
