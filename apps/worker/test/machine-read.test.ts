import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { digest } from "../src/services/setup.ts";
import { machinesResponseSchema } from "@palsproxy/contracts";

test("machine reads require ownership and explicit key resources without exposing credentials", async (t) => {
  const f = await circleFixture(t),
    repo = new MachineRepository(f.db);
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "session" as const,
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const first = crypto.randomUUID(),
    second = crypto.randomUUID();
  await repo.create(p, first, { name: "Private server" });
  await repo.create(p, second, { name: "Other server" });
  const response = await f.request("/machines", "alice", "GET");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const page = machinesResponseSchema.parse(await response.json());
  assert.equal(page.items.length, 2);
  assert.ok(!JSON.stringify(page).includes("token"));
  assert.deepEqual(
    await (await f.request("/machines", "owner", "GET")).json(),
    { items: [], next_cursor: null },
  );
  assert.equal(
    (await f.request("/machines/" + first, "owner", "GET")).status,
    404,
  );
  assert.equal(
    (await f.request("/machines?cursor=invalid", "alice", "GET")).status,
    400,
  );
  const scoped = await f.createKey("alice", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [first] },
  });
  const get = (path: string, token: string) =>
    f.request(path, "unknown", "GET", undefined, {
      Authorization: "Bearer " + token,
    });
  assert.deepEqual(
    (await (await get("/machines", scoped.token)).json()).items.map(
      (v: { id: string }) => v.id,
    ),
    [first],
  );
  assert.equal((await get("/machines/" + second, scoped.token)).status, 404);
  const empty = await f.createKey("alice", ["machines:read"]);
  assert.deepEqual(await (await get("/machines", empty.token)).json(), {
    items: [],
    next_cursor: null,
  });
  const wrong = await f.createKey("alice", ["members:read"], {
    ...f.policy,
    machines: { existing_ids: [first] },
  });
  assert.equal((await get("/machines", wrong.token)).status, 403);
  const owner = await f.createKey("owner", ["machines:read"], {
    ...f.policy,
    machines: { existing_ids: [first] },
  });
  assert.equal((await get("/machines/" + first, owner.token)).status, 404);
  await f.db.batch(
    Array.from({ length: 50 }, (_, i) =>
      repo.statement(
        "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
        crypto.randomUUID(),
        p.id,
        "Page server " + i,
        new Date().toISOString(),
      ),
    ),
  );
  const firstPage = machinesResponseSchema.parse(
    await (await f.request("/machines", "alice", "GET")).json(),
  );
  assert.equal(firstPage.items.length, 50);
  assert.ok(firstPage.next_cursor);
  const next = machinesResponseSchema.parse(
    await (
      await f.request(
        "/machines?cursor=" + firstPage.next_cursor,
        "alice",
        "GET",
      )
    ).json(),
  );
  assert.equal(next.items.length, 2);
  assert.equal(next.next_cursor, null);
  assert.equal(
    new Set([...firstPage.items, ...next.items].map((r) => r.id)).size,
    52,
  );
  assert.equal(
    (await (await get("/machines", scoped.token)).json()).items.length,
    1,
  );
  await repo
    .statement("UPDATE api_keys SET revoked_at=1 WHERE id=?", scoped.key.id)
    .run();
  assert.equal((await get("/machines", scoped.token)).status, 401);
  await repo
    .statement("UPDATE sessions SET revoked_at=1 WHERE token_hash=?", p.hash)
    .run();
  await assert.rejects(() => repo.list(p));
});
