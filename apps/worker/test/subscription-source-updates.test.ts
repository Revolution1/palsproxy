import { subscriptionSourceUpdatesSchema } from "@palsproxy/contracts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { subscriptionSyncHistory } from "./fixtures/subscription-sync-history.ts";

test("subscription source history reports actual scheduled snapshot changes and failures without claiming client delivery", async (t) => {
  const f = await circleFixture(t),
    { source, sub, success, failed } = await subscriptionSyncHistory(f);
  const path = `/subscriptions/${sub.id}/source-updates`;
  const response = await f.request(path, "bob");
  assert.equal(response.status, 200, await response.clone().text());
  const body = subscriptionSourceUpdatesSchema.parse(await response.json());
  assert.equal(body.items[0].id, failed);
  const item = body.items.find((e) => e.id === success)!;
  assert.deepEqual(item.changes, {
    before: 2,
    after: 2,
    added: 1,
    removed: 1,
    renamed: 1,
  });
  assert.equal(item.trigger, "scheduled");
  assert.equal(body.items.find((e) => e.id === failed)!.changes, null);
  assert.equal(body.items.find((e) => e.id === failed)!.state, "failed");
  assert.equal(
    body.items.find((e) => e.id === failed)!.error_code,
    "source_fetch_failed",
  );
  assert.equal(
    body.items.find((e) => e.id === source.remote.sync.id)!.trigger,
    "manual",
  );
  assert(!JSON.stringify(body).includes("private-"));
  assert(!JSON.stringify(body).includes("stable.invalid"));
  assert.equal(
    (await (await f.request(`/subscriptions/${sub.id}`, "bob")).json())
      .revision,
    1,
  );
  assert.equal(
    (await (await f.request(`/subscriptions/${sub.id}/history`, "bob")).json())
      .items.length,
    1,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal((await f.request(path, "alice")).status, 404);
  assert.equal((await f.request(path + "?cursor=bad", "bob")).status, 400);
  const key = await f.createKey("bob", ["subscriptions:read", "sources:read"], {
    ...f.policy,
    subscriptions: { existing_ids: [sub.id], allow_create: false },
    sources: { existing_ids: [source.id], allow_create: false },
  });
  assert.equal(
    (await (await f.request(path, key.token)).json()).items.length,
    3,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.sources.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    (await (await f.request(path, key.token)).json()).items.length,
    0,
  );
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["subscriptions:read"]), key.key.id)
    .run();
  assert.equal((await f.request(path, key.token)).status, 403);
  // Legacy jobs must remain unknown rather than showing invented zero changes.
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET previous_snapshot_id=NULL,result_snapshot_id=NULL WHERE id=?",
    )
    .bind(success)
    .run();
  assert.equal(
    subscriptionSourceUpdatesSchema
      .parse(await (await f.request(path, "bob")).json())
      .items.find((e) => e.id === success)!.changes,
    null,
  );
  // Revoked sharing removes historical names and counts as well as current nodes.
  await f.db
    .prepare(
      "UPDATE sources SET visibility='private',sharing=?,revision=revision+1 WHERE id=?",
    )
    .bind(
      JSON.stringify({
        visibility: "private",
        groups: [],
        excluded_member_ids: [],
      }),
      source.id,
    )
    .run();
  assert.deepEqual((await (await f.request(path, "bob")).json()).items, []);
});

test("sync snapshot migration preserves completed tasks and links; source history pagination survives newer events", async (t) => {
  const f = await circleFixture(t),
    { source, sub } = await subscriptionSyncHistory(f);
  const before = await f.db
    .prepare("SELECT id,state,finished_at FROM source_sync_jobs ORDER BY id")
    .all();
  const saved = await (
    await f.request(`/subscriptions/${sub.id}`, "bob")
  ).json();
  await f.db.prepare("DROP INDEX source_sync_finished").run();
  await f.db
    .prepare("ALTER TABLE source_sync_jobs DROP COLUMN previous_snapshot_id")
    .run();
  await f.db
    .prepare("ALTER TABLE source_sync_jobs DROP COLUMN result_snapshot_id")
    .run();
  const { readFile } = await import("node:fs/promises");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0056_source_sync_snapshots.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of sql
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db
      .prepare("SELECT id,state,finished_at FROM source_sync_jobs ORDER BY id")
      .all()).results,
    before.results,
  );
  assert.deepEqual(
    await (await f.request(`/subscriptions/${sub.id}`, "bob")).json(),
    saved,
  );
  const path = `/subscriptions/${sub.id}/source-updates`;
  const legacy = subscriptionSourceUpdatesSchema.parse(
    await (await f.request(path, "bob")).json(),
  );
  assert(legacy.items.every((item) => item.changes === null));
  await f.db.batch(
    Array.from({ length: 51 }, (_, i) =>
      f.db
        .prepare(
          "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,created_at,finished_at) VALUES(?,?,1,'succeeded',1,?)",
        )
        .bind(crypto.randomUUID(), source.id, 100 + i),
    ),
  );
  const first = subscriptionSourceUpdatesSchema.parse(
    await (await f.request(path, "bob")).json(),
  );
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  await f.db
    .prepare(
      "INSERT INTO source_sync_jobs(id,source_id,expected_revision,state,created_at,finished_at) VALUES(?,?,1,'succeeded',1,?)",
    )
    .bind(crypto.randomUUID(), source.id, Math.floor(Date.now() / 1000) + 10)
    .run();
  const second = subscriptionSourceUpdatesSchema.parse(
    await (
      await f.request(path + "?cursor=" + first.next_cursor, "bob")
    ).json(),
  );
  assert.equal(second.items.length, 4);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((item) => item.id)).size,
    54,
  );
  const spec = await (await f.request("/openapi.json", "bob")).json();
  assert.equal(
    spec.paths["/api/v1/subscriptions/{id}/source-updates"].get.responses["200"]
      .content["application/json"].schema.$ref,
    "#/components/schemas/SubscriptionSourceUpdates",
  );
});
