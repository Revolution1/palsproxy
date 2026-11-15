import { seedHeartbeat } from "./fixtures/observation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import { machineConnectionState } from "@palsproxy/contracts";
import type { Principal } from "../src/services/principal.ts";
test("machine filters precede pagination, use literal names and preserve owner/key boundaries", async (t) => {
  const f = await circleFixture(t),
    now = Date.now(),
    stamp = new Date(now).toISOString();
  const insert = async (
    id: string,
    name: string,
    owner = f.ids.alice,
    state = "paired",
    received: string | null = stamp,
  ) => {
    const statement = f.db
      .prepare(
        "INSERT INTO machines(id,owner_id,name,created_at,enrollment_state) VALUES(?,?,?,?,?)",
      )
      .bind(id,owner,name,stamp,state);
    await statement.run();
    if(received && state!=="pending") await seedHeartbeat(f.db,id,{boot_id:crypto.randomUUID(),sequence:1,sampled_at:received,agent_version:"test",applied_revision:0,core_state:"not_configured"},received);
  };
  const ids = Array.from(
    { length: 57 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  );
  const target = "ffffffff-ffff-4fff-bfff-ffffffffffff";
  await Promise.all([
    ...ids.map((id) => insert(id, "Fleet server")),
    insert(target, "Target %_literal"),
    insert(crypto.randomUUID(), "Target %_literal", f.ids.bob),
    insert(crypto.randomUUID(), "Fleet pending", f.ids.alice, "pending"),
    insert(
      crypto.randomUUID(),
      "Fleet stale",
      f.ids.alice,
      "paired",
      new Date(now - 120000).toISOString(),
    ),
  ]);
  const list = async (q: string) =>
    await (await f.request("/machines?" + q, "alice")).json();
  const first = await list("q=fLeEt&connection=connected");
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  const second = await list(
    "q=fLeEt&connection=connected&cursor=" + first.next_cursor,
  );
  assert.equal(second.items.length, 7);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((m: any) => m.id)).size,
    57,
  );
  assert.deepEqual(
    (await list("q=" + encodeURIComponent("%_literal"))).items.map(
      (m: any) => m.id,
    ),
    [target],
  );
  assert.equal((await list("q=Fleet&connection=pending")).items.length, 1);
  assert.equal((await list("q=Fleet&connection=stale")).items.length, 1);
  for (const query of [
    "connection=healthy",
    "q=" + "a".repeat(81),
    "cursor=bad",
    "unrecognized=1",
  ])
    assert.equal((await f.request("/machines?" + query, "alice")).status, 400);
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [target], allow_create: false },
  });
  assert.deepEqual(
    (await (await f.request("/machines?q=Target", key.token)).json()).items.map(
      (m: any) => m.id,
    ),
    [target],
  );
  assert.equal(
    (await (await f.request("/machines?q=Fleet", key.token)).json()).items
      .length,
    0,
  );
  const p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    },
    repo = new MachineRepository(f.db);
  // Compare SQL filtering to the client contract at the exact same observation time.
  const boundary = Array.from({ length: 4 }, () => crypto.randomUUID());
  await Promise.all(
    boundary.map((id, i) =>
      insert(
        id,
        "Boundary",
        f.ids.alice,
        "paired",
        i === 3 ? null : new Date(now + [1, -90000, -90001][i]).toISOString(),
      ),
    ),
  );
  for (const state of ["connected", "stale", "unknown"] as const) {
    const rows = await repo.list(
      p,
      "",
      undefined,
      { q: "Boundary", connection: state },
      now,
    );
    assert(rows.every((row) => machineConnectionState(row, now) === state));
    assert.equal(rows.length, state === "unknown" ? 2 : 1);
  }
  const api = await (await f.request("/openapi.json")).json();
  for (const name of ["q", "connection", "cursor"])
    assert(
      api.paths["/api/v1/machines"].get.parameters.some(
        (p: any) => p.name === name,
      ),
    );
});
