import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("history migration preserves populated subscriptions and default links", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Upgrade source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "example.invalid",
          port: 443,
          password: "synthetic",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const input = {
    name: "Before history",
    target: "clash-meta",
    // Preserve an existing subscription that leaves DNS to the client.
    routing: {},
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const created = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(created.status, 201);
  const before = await created.json(),
    path = `/subscriptions/${before.id}`;
  assert.deepEqual(before.routing, {});
  const link = await (await f.request(path + "/link", "alice")).json();
  // Recreate the pre-0053 boundary with existing subscription and link rows.
  await f.db.prepare("DROP TABLE subscription_history").run();
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0053_subscription_history.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(migration))
    await f.db.prepare(sql).run();
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  let history = await (await f.request(path + "/history", "alice")).json();
  assert.deepEqual(history.items, []);
  assert.equal(history.current_configuration_revision, null);
  assert.equal(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
  // Current application writes require the complete upgraded history schema.
  const outputMigration = await readFile(
    new URL(
      "../../../packages/database/migrations/0060_subscription_history_output.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const sql of migrationStatements(outputMigration))
    await f.db.prepare(sql).run();
  assert.deepEqual(await (await f.request(path, "alice")).json(), before);
  const saved = await f.request(
    path,
    "alice",
    "PUT",
    { ...input, name: "After history" },
    { "If-Match": '"1"' },
  );
  assert.equal(saved.status, 200);
  history = await (await f.request(path + "/history", "alice")).json();
  assert.deepEqual(
    history.items.map((row: any) => row.action),
    ["updated", "baseline"],
  );
  const baseline = await (
    await f.request(path + "/history/" + history.items[1].id, "alice")
  ).json();
  assert.deepEqual(baseline.input, { ...input, template: null, script: null });
  assert.equal(baseline.actor_id, null);
  assert.equal(baseline.node_changes, null);
  assert.equal(history.items[0].node_changes, null);
  assert.equal(
    (await (await f.request(path + "/link", "alice")).json()).url,
    link.url,
  );
  assert.equal(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const list = spec.paths["/api/v1/subscriptions/{id}/history"].get;
  assert.equal(
    list.parameters.find((p: any) => p.name === "cursor").schema.pattern,
    "^[1-9][0-9]*$",
  );
  const detail =
    spec.paths["/api/v1/subscriptions/{id}/history/{historyId}"].get;
  assert.equal(
    detail.parameters.find((p: any) => p.name === "historyId").schema.format,
    "uuid",
  );
});
