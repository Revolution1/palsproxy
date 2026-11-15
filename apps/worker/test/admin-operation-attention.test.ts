import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { ScriptExecutionRepository } from "../src/repositories/script-executions.ts";

test("overview and task attention filters share time windows and states", async (t) => {
  const f = await circleFixture(t),
    now = Math.floor(Date.now() / 1000);
  const remote = await (
    await f.request("/sources", "alice", "POST", {
      name: "Remote",
      kind: "subscription_url",
      url: "https://private.invalid/SECRET",
    })
  ).json();
  await f.db
    .prepare(
      "UPDATE source_sync_jobs SET state='failed',finished_at=?,error_code='source_fetch_failed' WHERE id=?",
    )
    .bind(now, remote.remote.sync.id)
    .run();
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Private",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "SECRET",
        },
      ],
    })
  ).json();
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Personal",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    })
  ).json();
  await f.db
    .prepare(
      "INSERT INTO subscription_generation_state(subscription_id,status,error_code) VALUES(?,'failed','subscription_empty') ON CONFLICT(subscription_id) DO UPDATE SET status='failed',lease_until=0,error_code='subscription_empty'",
    )
    .bind(sub.id)
    .run();
  const runs = new ScriptExecutionRepository(f.db);
  const failed = await runs.start();
  await runs.finish(failed, true);
  const unknown = await runs.start();
  await f.db
    .prepare("UPDATE script_execution_runs SET started_at=? WHERE id=?")
    .bind(now - 400, unknown)
    .run();
  const success = await runs.start();
  await runs.finish(success, false);
  const old = await runs.start();
  await runs.finish(old, true);
  await f.db
    .prepare("UPDATE script_execution_runs SET started_at=? WHERE id=?")
    .bind(now - 604900, old)
    .run();
  const overview = await (await f.request("/admin/overview", "owner")).json();
  assert.deepEqual(overview.operation_attention.counts, {
    sync: 1,
    generation: 1,
    script: 2,
  });
  assert.equal(overview.operation_attention.items[0].id, unknown);
  assert.equal(overview.operation_attention.items[0].state, "unknown");
  assert.ok(!JSON.stringify(overview).includes("SECRET"));
  const key = await f.createKey("owner", ["site:manage"]);
  for (const kind of ["sync", "generation", "script"]) {
    const response = await f.request(
      "/admin/operations?state=attention&kind=" + kind,
      key.token,
    );
    assert.equal(response.status, 200);
    const list = await response.json();
    assert.equal(list.items.length, overview.operation_attention.counts[kind]);
    assert.ok(
      list.items.every((row: { state: string }) =>
        ["failed", "unknown"].includes(row.state),
      ),
    );
  }
  const unknownOnly = await (
    await f.request("/admin/operations?kind=script&state=unknown", "owner")
  ).json();
  assert.deepEqual(
    unknownOnly.items.map((row: { id: string }) => row.id),
    [unknown],
  );
  await f.db
    .prepare(
      "UPDATE subscription_generation_state SET lease_until=? WHERE subscription_id=?",
    )
    .bind(now + 600, sub.id)
    .run();
  await f.db
    .prepare("UPDATE source_sync_jobs SET finished_at=? WHERE id=?")
    .bind(now - 86500, remote.remote.sync.id)
    .run();
  const fresh = await (await f.request("/admin/overview", "owner")).json();
  assert.deepEqual(fresh.operation_attention.counts, {
    sync: 0,
    generation: 0,
    script: 2,
  });
  assert.equal(
    (await f.request("/admin/operations?state=invalid", "owner")).status,
    400,
  );
  assert.equal((await f.request("/admin/overview", "alice")).status, 403);
  await f.db
    .prepare("UPDATE api_keys SET scopes='[]' WHERE id=?")
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request("/admin/operations?state=attention", key.token)).status,
    403,
  );
});
