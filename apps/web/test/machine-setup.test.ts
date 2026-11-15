import test from "node:test";
import assert from "node:assert/strict";
import { machineSchema } from "@palsproxy/contracts";
import { machineSetupState } from "../src/features/machine-library/setup-model.ts";
const now = Date.parse("2026-11-05T00:00:00Z");
function machine() {
  return machineSchema.parse({
    id: crypto.randomUUID(),
    owner_id: crypto.randomUUID(),
    name: "Server",
    revision: 1,
    desired_revision: 2,
    enrollment_state: "paired",
    created_at: new Date(now).toISOString(),
    last_received_at: new Date(now).toISOString(),
    heartbeat: {
      boot_id: crypto.randomUUID(),
      sequence: 1,
      sampled_at: new Date(now).toISOString(),
      agent_version: "test",
      applied_revision: 2,
      core_state: "running",
    },
  });
}
test("setup distinguishes identity, diagnostic heartbeat and current runtime", () => {
  const m = machine();
  assert.equal(machineSetupState(m, now), "reported");
  m.enrollment_state = "pending";
  assert.equal(machineSetupState(m, now), "pending");
  m.enrollment_state = "revoked";
  assert.equal(machineSetupState(m, now), "revoked");
  m.enrollment_state = "paired";
  m.heartbeat!.core_state = "not_configured";
  assert.equal(machineSetupState(m, now), "diagnostic");
  m.heartbeat!.core_state = "failed";
  assert.equal(machineSetupState(m, now), "failed");
  m.heartbeat!.core_state = "running";
  m.heartbeat!.applied_revision = 1;
  assert.equal(machineSetupState(m, now), "applying");
  m.heartbeat!.applied_revision = 2;
  m.heartbeat!.core_state = "starting";
  assert.equal(machineSetupState(m, now), "waiting");
  m.heartbeat = null;
  assert.equal(machineSetupState(m, now), "waiting");
});
test("old or future samples cannot certify a current runtime", () => {
  for (const delta of [-90_001, 1]) {
    const m = machine();
    m.heartbeat!.sampled_at = new Date(now + delta).toISOString();
    assert.equal(machineSetupState(m, now), "stale");
  }
  const m = machine();
  m.last_received_at = new Date(now - 90_001).toISOString();
  assert.equal(machineSetupState(m, now), "stale");
  m.last_received_at = null;
  assert.equal(machineSetupState(m, now), "waiting");
});

test("pause acknowledgment accepts an empty stopped fleet only at the fresh current revision", async () => {
  const { nodePauseAcknowledged } =
    await import("../src/features/machine-library/node-state-model.ts");
  const m = machine();
  m.heartbeat!.core_state = "stopped";
  assert.equal(nodePauseAcknowledged(m, now), true);
  m.heartbeat!.applied_revision--;
  assert.equal(nodePauseAcknowledged(m, now), false);
  m.heartbeat!.applied_revision++;
  m.heartbeat!.core_state = "running";
  assert.equal(nodePauseAcknowledged(m, now), true);
  assert.equal(nodePauseAcknowledged(m, now + 90001), false);
  m.heartbeat!.core_state = "failed";
  assert.equal(nodePauseAcknowledged(m, now), false);
});

test('inventory distinguishes intentionally stopped nodes from pending runtime and stale reports',async()=>{
 const {machineInventoryState}=await import('../src/features/machine-library/inventory-model.ts');
 const m=machine();m.heartbeat!.core_state='stopped';
 assert.equal(machineInventoryState(m,now),'waiting');
 m.node_counts={current:2,paused:2,archived:1};assert.equal(machineInventoryState(m,now),'idle');
 m.node_counts.paused=1;assert.equal(machineInventoryState(m,now),'waiting');
 m.node_counts={current:0,paused:0,archived:1};assert.equal(machineInventoryState(m,now),'idle');
 assert.equal(machineInventoryState(m,now+90001),'stale');
});
