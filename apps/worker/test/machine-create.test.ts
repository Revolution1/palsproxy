import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { machineSchema } from "@palsproxy/contracts";

test("machine creation is idempotent and key resource grants commit atomically", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("alice", ["machines:write", "machines:read"], {
    ...f.policy,
    machines: { existing_ids: [], allow_create: true },
  });
  const requestId = crypto.randomUUID();
  const create = (token: string, requestKey: string, name = "New server") =>
    f.request(
      "/machines",
      token,
      "POST",
      { name },
      { "Idempotency-Key": requestKey },
    );
  const pair = await Promise.all([
    create(key.token, requestId),
    create(key.token, requestId),
  ]);
  assert.deepEqual(
    pair.map((r) => r.status),
    [201, 201],
  );
  const results = await Promise.all(pair.map((r) => r.json()));
  assert.deepEqual(results[0], results[1]);
  const machine = machineSchema.parse(results[0]);
  assert.equal(machine.owner_id, f.ids.alice);
  assert.equal(machine.enrollment_state, "pending");
  assert.equal(
    (await f.request("/machines/" + machine.id, key.token)).status,
    200,
  );
  assert.equal((await create(key.token, requestId, "Different")).status, 409);
  const denied = await f.createKey("alice", ["machines:write"]);
  assert.equal((await create(denied.token, crypto.randomUUID())).status, 403);
  assert.equal((await create("alice", "")).status, 400);
  assert.equal(
    (
      await f.request(
        "/machines/" + machine.id,
        key.token,
        "PUT",
        { name: "Changed" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const replay = await create(key.token, requestId);
  assert.equal(replay.status, 409);
  assert.equal((await replay.json()).error.code, "idempotency_unavailable");
  const count = await f.db
    .prepare("SELECT COUNT(*) AS n FROM machines")
    .first<{ n: number }>();
  assert.equal(count!.n, 1);
  const full = await f.createKey("bob", ["machines:write"], {
    ...f.policy,
    machines: {
      existing_ids: Array.from({ length: 100 }, () => crypto.randomUUID()),
      allow_create: true,
    },
  });
  assert.equal((await create(full.token, crypto.randomUUID())).status, 409);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM machines")
      .first<{ n: number }>())!.n,
    1,
  );
  const owner = await create("owner", crypto.randomUUID());
  assert.equal(owner.status, 201);
  assert.equal((await owner.json()).owner_id, f.ids.owner);
});
