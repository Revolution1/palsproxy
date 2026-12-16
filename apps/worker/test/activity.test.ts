import test from "node:test";
import assert from "node:assert/strict";
import { activitySchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { digest } from "../src/services/setup.ts";

test("activity filters apply before stable pagination and include opaque session event IDs", async (t) => {
  const f = await circleFixture(t);
  const resource = crypto.randomUUID();
  const commands = Array.from({ length: 55 }, (_, index) =>
    f.db
      .prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        f.ids.alice,
        ["source.sync_failed", "source.sync_queued", "source.sync_cancelled"][
          index
        ] ?? "source.sync_succeeded",
        resource,
        new Date(Date.UTC(2026, 10, 1, 0, 0, index)).toISOString(),
      ),
  );
  await f.db.batch(commands);
  await f.db
    .prepare(
      "INSERT INTO audit_events(id,actor_id,action,resource_id,created_at) VALUES(?,?,?,?,?)",
    )
    .bind(
      crypto.randomUUID(),
      f.ids.bob,
      "source.created",
      resource,
      "2026-11-01T00:00:30.000Z",
    )
    .run();
  const filter =
    "object=source&from=2026-11-01T00:00:00Z&to=2026-11-02T00:00:00Z&resource_id=" +
    resource;
  const { ActivityRepository } =
    await import("../src/repositories/activity.ts");
  await new ActivityRepository(f.db).list(
    {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: Math.floor(Date.now() / 1000),
    },
    "",
    {},
  );
  const response = await f.request("/activity?" + filter, "alice");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const first = activitySchema.parse(await response.json());
  assert.equal(first.items.length, 50);
  const second = activitySchema.parse(
    await (
      await f.request(
        "/activity?" + filter + "&cursor=" + first.next_cursor,
        "alice",
      )
    ).json(),
  );
  assert.equal(second.items.length, 5);
  assert.equal(
    new Set([...first.items, ...second.items].map((x) => x.id)).size,
    55,
  );
  assert.equal(second.items.at(-1)!.result, "failed");
  assert.equal(first.items[0].result, "succeeded");
  assert.deepEqual(
    new Set(second.items.map((row) => row.result)),
    new Set(["succeeded", "queued", "cancelled", "failed"]),
  );
  const failures = activitySchema.parse(
    await (await f.request("/activity?" + filter + "&result=failed", "alice")).json(),
  );
  assert.deepEqual(failures.items, [second.items.at(-1)]);
  assert.equal(failures.next_cursor, null);
  const boundary = activitySchema.parse(
    await (
      await f.request(
        "/activity?object=source&from=2026-11-01T00:00:00Z&to=2026-11-01T00:00:01Z",
        "alice",
      )
    ).json(),
  );
  assert.equal(boundary.items.length, 1);
  for (const query of [
    "object=bad",
    "result=bad",
    "from=bad",
    "from=2026-11-02T00:00:00Z&to=2026-11-01T00:00:00Z",
    "actor_id=" + f.ids.bob,
    "cursor=bad",
  ])
    assert.equal((await f.request("/activity?" + query, "alice")).status, 400);
  const revoked = await f.request(
    "/auth/sessions/revoke-others",
    "alice",
    "POST",
    {},
  );
  assert.equal(revoked.status, 200);
  const sessions = activitySchema.parse(
    await (await f.request("/activity?object=sessions", "alice")).json(),
  );
  assert.equal(sessions.items.length, 1);
  assert.match(sessions.items[0].id, /^[a-f0-9]{64}$/);
  assert.equal(sessions.items[0].result, "recorded");
  assert.equal(
    (await f.request("/activity?cursor=" + sessions.items[0].id, "alice"))
      .status,
    200,
  );
  assert.equal((await f.request("/activity", "none")).status, 401);
  const spec = await (await f.request("/openapi.json")).json();
  assert.deepEqual(
    spec.paths["/api/v1/activity"].get.parameters
      .filter((p: any) => p.in === "query")
      .map((p: any) => p.name)
      .sort(),
    ["cursor", "from", "object", "resource_id", "result", "to"],
  );
});

test("activity checks revoked credentials again at its final read", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("alice");
  assert.equal((await f.request("/activity", key.token)).status, 200);
  const narrow = await f.createKey("alice");
  assert.equal((await f.request("/activity", narrow.token)).status, 200);
  const { ActivityService } = await import("../src/services/activity.ts");
  const p = {
    id: f.ids.alice,
    role: "member" as const,
    kind: "key" as const,
    hash: await digest(key.token),
    created_at: Math.floor(Date.now() / 1000),
    key_id: key.key.id,
  };
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=1 WHERE token_hash=?")
    .bind(p.hash)
    .run();
  await assert.rejects(
    () => new ActivityService(f.env, p).list({}),
    (e: any) => e.status === 403,
  );
  const raw = f.cookies.alice.split("=")[1];
  const principal = { ...p, kind: "session" as const, hash: await digest(raw) };
  await f.db
    .prepare("UPDATE sessions SET revoked_at=1 WHERE token_hash=?")
    .bind(principal.hash)
    .run();
  await assert.rejects(
    () => new ActivityService(f.env, principal).list({}),
    (e: any) => e.status === 403,
  );
});
