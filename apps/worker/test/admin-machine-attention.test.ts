import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { machineSchema } from "@palsproxy/contracts";
import { machineOperationView } from "../src/repositories/machine-operation-view.ts";
import { machineInventoryState } from "../../web/src/features/machine-library/inventory-model.ts";

test("admin runtime summaries match owned server states and expose metadata only", async (t) => {
  const f = await circleFixture(t),
    now = Date.now();
  const base = {
    owner_id: f.ids.alice,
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
      agent_version: "private-version",
      applied_revision: 2,
      core_state: "running",
    },
    node_counts: { current: 0, paused: 0, archived: 0 },
  };
  const cases = [
    {},
    { enrollment_state: "pending" },
    { enrollment_state: "revoked" },
    { last_received_at: new Date(now - 90001).toISOString() },
    { last_received_at: new Date(now + 1).toISOString() },
    { heartbeat: null, last_received_at: null },
    ...["failed", "not_configured", "starting", "stopped"].map(
      (core_state) => ({ heartbeat: { ...base.heartbeat, core_state } }),
    ),
    { heartbeat: { ...base.heartbeat, applied_revision: 1 } },
    {
      heartbeat: {
        ...base.heartbeat,
        sampled_at: new Date(now - 90001).toISOString(),
      },
    },
    {
      heartbeat: {
        ...base.heartbeat,
        sampled_at: new Date(now + 1).toISOString(),
      },
    },
    { last_received_at: new Date(now - 90000).toISOString() },
  ];
  for (const change of cases) {
    const machine = machineSchema.parse({
      ...base,
      ...change,
      id: crypto.randomUUID(),
    });
    await f.db
      .prepare(
        "INSERT INTO machines(id,owner_id,name,revision,desired_revision,enrollment_state,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        machine.id,
        machine.owner_id,
        machine.name,
        machine.revision,
        machine.desired_revision,
        machine.enrollment_state,
        machine.created_at,
      )
      .run();
    if(machine.heartbeat) await seedHeartbeat(f.db,machine.id,machine.heartbeat,machine.last_received_at!);
    const row = await f.db
      .prepare("SELECT * FROM (" + machineOperationView(now) + ") WHERE id=?")
      .bind(machine.id)
      .first<{ state: string }>();
    assert.equal(
      row!.state,
      machineInventoryState(machine, now),
      JSON.stringify(change),
    );
  }
  const response = await f.request("/admin/overview", "owner");
  assert.equal(response.status, 200);
  const overview = await response.json();
  assert.ok(overview.machine_attention.count > 5);
  assert.equal(overview.machine_attention.items.length, 5);
  assert.equal(overview.machine_attention.items[0].state, "failed");
  assert.ok(!JSON.stringify(overview).includes("private-version"));
  assert.ok(!JSON.stringify(overview).includes("boot_id"));
  const key = await f.createKey("owner", ["site:manage"]);
  assert.equal((await f.request("/admin/overview", key.token)).status, 200);
  assert.equal((await f.request("/admin/overview", "alice")).status, 403);
  assert.equal(
    (
      await f.request(
        "/machines/" + overview.machine_attention.items[0].id,
        "owner",
      )
    ).status,
    404,
  );
});
