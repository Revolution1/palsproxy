import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { MachineHeartbeatRepository } from "../src/repositories/machine-heartbeats.ts";
import { ResourceHistoryRepository } from "../src/repositories/resource-history.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
import { resourceHistorySchema } from "@palsproxy/contracts";
test("resource history stores only accepted heartbeats and enforces current machine grants", async (t) => {
  const f = await circleFixture(t),
    now = Date.now(),
    id = crypto.randomUUID(),
    boot = crypto.randomUUID(),
    token = "pm_" + "d".repeat(64),
    hash = await digest(token);
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  await new MachineRepository(f.db).create(p, id, { name: "Resources" });
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(id)
    .run();
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, hash)
    .run();
  const report = {
    boot_id: boot,
    sequence: 1,
    sampled_at: new Date(now - 100000).toISOString(),
    agent_version: "test",
    applied_revision: 0,
    core_state: "running" as const,
    resources: {
      scope: "system_visible" as const,
      cpu: { percent: 25, interval_ms: 30000 },
      memory: null,
    },
  };
  const repo = new MachineHeartbeatRepository(f.db);
  assert.deepEqual(
    await repo.receive(hash, report, new Date(now - 100000).toISOString()),
    { accepted: true },
  );
  assert.deepEqual(
    await repo.receive(hash, report, new Date(now - 90000).toISOString()),
    { accepted: false },
  );
  assert.deepEqual(
    await repo.receive(
      hash,
      { ...report, sequence: 3 },
      new Date(now - 50000).toISOString(),
    ),
    { accepted: true },
  );
  assert.deepEqual(
    await repo.receive(
      hash,
      { ...report, sequence: 2 },
      new Date(now - 40000).toISOString(),
    ),
    { accepted: false },
  );
  assert.deepEqual(
    await repo.receive(
      hash,
      { ...report, boot_id: crypto.randomUUID(), resources: undefined },
      new Date(now - 10000).toISOString(),
    ),
    { accepted: true },
  );
  const params = new URLSearchParams({
      from: new Date(now - 3600000).toISOString(),
      to: new Date(now + 1000).toISOString(),
    }),
    path = `/machines/${id}/resources/history?${params}`;
  const response = await f.request(path, "alice");
  assert.equal(response.status, 200);
  const history = resourceHistorySchema.parse(await response.json());
  assert.equal(history.points.length, 3);
  assert.equal(history.points[0].resources?.cpu?.percent, 25);
  assert.equal(history.points[2].resources, null);
  assert.equal((await f.request(path, "bob")).status, 404);
  assert.equal((await f.request(path, "owner")).status, 404);
  const key = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [id], allow_create: false },
  });
  assert.equal((await f.request(path, key.token)).status, 200);
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal((await f.request(path, key.token)).status, 404);
  const openapi = (await (await f.request("/openapi.json")).json()) as any;
  assert.equal(
    openapi.paths["/api/v1/machines/{id}/resources/history"].get[
      "x-required-scope"
    ],
    "machines:read",
  );
  assert.deepEqual(await new ResourceHistoryRepository(f.db).prune(now+172800000), {deleted:2});
  assert.equal(await f.db.prepare("SELECT count(*) n FROM machine_resource_observations").first("n"),1);
  const current = JSON.parse(
    (await f.db
      .prepare("SELECT heartbeat FROM machine_runtime WHERE id=?")
      .bind(id)
      .first("heartbeat")) as string,
  );
  // A duplicate current observation cannot mutate the journal or head.
  assert.deepEqual(
    await repo.receive(hash, current, new Date(now).toISOString()),
    { accepted: false },
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) AS n FROM machine_heartbeat_journal")
      .first("n"),
    1,
  );
});
