import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("overview source attention and governance filters share current state and access rules", async (t) => {
  const f = await circleFixture(t),
    ids: string[] = [];
  for (let index = 0; index < 8; index++) {
    const response = await f.request("/sources", "alice", "POST", {
      name: "Attention source " + index,
      kind: "subscription_url",
      refresh_interval_seconds: null,
      url: "https://private.invalid/sub?token=PRIVATE_" + index,
    });
    assert.equal(response.status, 201);
    ids.push((await response.json()).id);
  }
  const govern = (id: string, action: string, revision: number) =>
    f.request(
      "/admin/resources/" + id + "/governance",
      "owner",
      "POST",
      { action, reason: "Review source state" },
      { "If-Match": `"${revision}"` },
    );
  assert.equal((await govern(ids[0], "quarantine", 1)).status, 200);
  assert.equal((await govern(ids[1], "quarantine", 1)).status, 200);
  assert.equal((await govern(ids[1], "release", 2)).status, 200);
  await f.db
    .prepare(
      "UPDATE source_remote SET last_error='source_fetch_failed' WHERE source_id=?",
    )
    .bind(ids[2])
    .run();
  await f.db
    .prepare(
      "INSERT INTO source_refresh_schedules(source_id,owner_id,owner_epoch,interval_seconds,status,next_run_at,updated_at) SELECT ?,id,source_refresh_epoch,3600,'blocked',NULL,unixepoch() FROM members WHERE id=?",
    )
    .bind(ids[3], f.ids.alice)
    .run();
  await f.db
    .prepare("UPDATE sources SET status='archived' WHERE id=?")
    .bind(ids[4])
    .run();
  await f.db
    .prepare("UPDATE sources SET deleted_at=? WHERE id=?")
    .bind(new Date().toISOString(), ids[5])
    .run();
  const response = await f.request("/admin/overview", "owner");
  assert.equal(response.status, 200);
  const overview = await response.json(),
    summary = overview.source_attention;
  assert.equal(summary.count, 6);
  assert.equal(summary.items.length, 5);
  assert.deepEqual(
    summary.items.slice(0, 4).map((item: any) => item.reason),
    ["quarantined", "review", "refresh_blocked", "sync_failed"],
  );
  assert(!JSON.stringify(overview).includes("PRIVATE_"));
  assert(!JSON.stringify(overview).includes("private.invalid"));
  const all = await (
    await f.request("/admin/resources?attention=any", "admin")
  ).json();
  assert.equal(all.items.length, summary.count);
  for (const [reason, count] of [
    ["quarantined", 1],
    ["review", 1],
    ["refresh_blocked", 1],
    ["sync_failed", 1],
    ["awaiting_first_sync", 2],
  ] as const) {
    const filtered = await f.request(
      "/admin/resources?attention=" + reason,
      "owner",
    );
    assert.equal(filtered.status, 200);
    assert.equal((await filtered.json()).items.length, count);
  }
  const located = await (
    await f.request("/admin/resources?source_id=" + ids[7], "owner")
  ).json();
  assert.deepEqual(
    located.items.map((item: any) => item.id),
    [ids[7]],
  );
  assert.equal(
    (await f.request("/admin/resources?attention=invalid", "owner")).status,
    400,
  );
  assert.equal(
    (await f.request("/admin/resources?attention=any", "alice")).status,
    403,
  );
  assert.equal((await f.request("/admin/overview", "alice")).status, 403);
  const key = await f.createKey("owner");
  assert.deepEqual(
    (await (await f.request("/admin/overview", key.token)).json())
      .source_attention,
    summary,
  );
  assert.equal(
    (await f.request("/admin/resources?source_id=" + ids[7], key.token)).status,
    200,
  );
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?")
    .bind(key.key.id)
    .run();
  assert.equal((await f.request("/admin/overview", key.token)).status, 401);
  await f.db
    .prepare(
      "UPDATE source_remote SET last_error=NULL,last_success_at=unixepoch() WHERE source_id=?",
    )
    .bind(ids[2])
    .run();
  const resolved = await (await f.request("/admin/overview", "owner")).json();
  assert.equal(resolved.source_attention.count, 5);
  const api = await (await f.request("/openapi.json", "owner")).json();
  const names = api.paths["/api/v1/admin/resources"].get.parameters.map(
    (parameter: any) => parameter.name,
  );
  assert(names.includes("attention"));
  assert(names.includes("source_id"));
});
