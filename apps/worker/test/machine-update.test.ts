import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";

test("machine rename uses optimistic concurrency, owned resource scopes and atomic audit", async (t) => {
  const f = await circleFixture(t),
    repo = new MachineRepository(f.db);
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const id = crypto.randomUUID();
  await repo.create(p, id, { name: "Initial" });
  const update = (
    who: string,
    version: number,
    name = "Updated",
    extra: Record<string, string> = {},
  ) =>
    f.request(
      "/machines/" + id,
      who,
      "PUT",
      { name },
      { "If-Match": `"${version}"`, ...extra },
    );
  assert.equal((await update("owner", 1)).status, 409);
  assert.equal((await update("alice", 1, "", {})).status, 400);
  assert.equal(
    (
      await update("alice", 1, "Invalid origin", {
        Origin: "https://other.invalid",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request("/machines/" + id, "alice", "PUT", {
        name: "Missing version",
      })
    ).status,
    400,
  );
  const read = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [id] },
  });
  const empty = await f.createKey("alice", ["machines:write"]);
  const write = await f.createKey("alice", ["machines:write"], {
    ...f.policy,
    machines: { existing_ids: [id] },
  });
  assert.equal((await update(read.token, 1)).status, 403);
  assert.equal((await update(empty.token, 1)).status, 403);
  const concurrent = await Promise.all([
    update("alice", 1, "Session rename"),
    update(write.token, 1, "Key rename"),
  ]);
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await repo.list(p, "", id))[0].revision, 2);
  assert.equal((await update(write.token, 2, "Final name")).status, 200);
  const row = (await repo.list(p, "", id))[0];
  assert.equal(row.name, "Final name");
  assert.equal(row.revision, 3);
  const count = await repo
    .statement(
      "SELECT COUNT(*) AS n FROM audit_events WHERE resource_id=? AND action='machine.updated'",
      id,
    )
    .first<{ n: number }>();
  assert.equal(count!.n, 2);
  await repo
    .statement("UPDATE api_keys SET revoked_at=1 WHERE id=?", write.key.id)
    .run();
  assert.equal((await update(write.token, 3)).status, 401);
  assert.equal((await repo.list(p, "", id))[0].revision, 3);
});
