import test from "node:test";
import assert from "node:assert/strict";
import {
  machineHeartbeatSchema,
  machineResourcesSchema,
  machineResourcesState,
} from "@palsproxy/contracts";
const resources = {
  scope: "system_visible",
  cpu: { percent: 25, interval_ms: 1000 },
  memory: { total_bytes: "1024", available_bytes: "256", used_percent: 75 },
} as const;
test("resource contracts preserve old agents and reject invalid samples", () => {
  const heartbeat = {
    boot_id: crypto.randomUUID(),
    sequence: 1,
    sampled_at: new Date().toISOString(),
    agent_version: "test",
    applied_revision: 0,
    core_state: "running",
  };
  assert(machineHeartbeatSchema.safeParse(heartbeat).success);
  assert(machineHeartbeatSchema.safeParse({ ...heartbeat, resources }).success);
  assert(
    machineResourcesSchema.safeParse({ ...resources, cpu: null, memory: null })
      .success,
  );
  assert(
    !machineResourcesSchema.safeParse({
      ...resources,
      cpu: { percent: 101, interval_ms: 1000 },
    }).success,
  );
  assert(
    !machineResourcesSchema.safeParse({
      ...resources,
      cpu: { percent: 1, interval_ms: 0 },
    }).success,
  );
  assert(
    !machineResourcesSchema.safeParse({
      ...resources,
      memory: { ...resources.memory, available_bytes: "1025" },
    }).success,
  );
  assert(
    !machineResourcesSchema.safeParse({
      ...resources,
      memory: { ...resources.memory, total_bytes: "18446744073709551616" },
    }).success,
  );
  const now = Date.now();
  const machine = {
    enrollment_state: "paired" as const,
    last_received_at: new Date(now).toISOString(),
    heartbeat: machineHeartbeatSchema.parse({
      ...heartbeat,
      sampled_at: new Date(now).toISOString(),
      resources,
    }),
  };
  assert.equal(machineResourcesState(machine, now), "current");
  assert.equal(machineResourcesState(machine, now + 90001), "stale");
  assert.equal(
    machineResourcesState({ ...machine, enrollment_state: "revoked" }, now),
    "stale",
  );
  assert.equal(
    machineResourcesState(
      { ...machine, heartbeat: { ...machine.heartbeat, resources: undefined } },
      now,
    ),
    "unavailable",
  );
  assert.equal(machineResourcesState(machine, now - 1), "stale");
});
