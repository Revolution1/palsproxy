import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { readHistoricalOutput } from "../src/services/subscription-history-snapshot.ts";
import type { SubscriptionHistoryRow } from "../src/repositories/subscription-history-row.ts";

async function fixture(t: any) {
  const f = await circleFixture(t);
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Output source",
      kind: "manual",
      nodes: ["A", "B", "C"].map((name) => ({
        name,
        protocol: "ss",
        server: "secret-output.invalid",
        port: 443,
        password: "output-secret-canary-" + name,
        cipher: "aes-128-gcm",
      })),
    })
  ).json();
  const input = {
    name: "Output history",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
  };
  const response = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(response.status, 201, await response.clone().text());
  const sub = await response.json();
  const path = `/subscriptions/${sub.id}`;
  const save = (revision: number, body: any) =>
    f.request(path, "alice", "PUT", body, { "If-Match": `"${revision}"` });
  const history = async () =>
    (await f.request(path + "/history", "alice")).json();
  return { ...f, source, input, sub, path, save, history };
}

test("saved output changes count processed selections and aliases, preserve failure atomicity and never expose connection details", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.history()).items[0].node_changes, null);
  const input = {
    ...f.input,
    inputs: [
      {
        ...f.input.inputs[0],
        selector: {
          mode: "fixed",
          node_ids: [f.source.nodes[0].id, f.source.nodes[1].id],
        },
        output_aliases: { [f.source.nodes[0].id]: "Renamed output" },
      },
    ],
  };
  assert.equal((await f.save(1, input)).status, 200);
  const changed = await f.history();
  assert.deepEqual(changed.items[0].node_changes, {
    added: 0,
    removed: 1,
    renamed: 1,
  });
  assert.equal(changed.items[0].node_count, 2);
  assert.equal((await f.save(1, f.input)).status, 409);
  assert.deepEqual(await f.history(), changed);
  assert.equal((await f.request(f.path + "/history", "bob")).status, 404);
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  const row = await f.db
    .prepare("SELECT * FROM subscription_history WHERE id=?")
    .bind(changed.items[0].id)
    .first<SubscriptionHistoryRow>();
  assert(row?.output_ciphertext?.startsWith("v1."));
  assert(!JSON.stringify(row).includes("Renamed output"));
  const projection = await readHistoricalOutput(f.env, row!);
  assert.equal(projection?.length, 2);
  assert.equal(projection?.[0].name, "Renamed output");
  for (const secret of [
    "secret-output.invalid",
    "output-secret-canary",
    "password",
    "server",
  ]) {
    assert(!JSON.stringify(projection).includes(secret));
    assert(!JSON.stringify(changed).includes(secret));
  }
  assert.equal((await f.save(2, f.input)).status, 200);
  assert.deepEqual((await f.history()).items[0].node_changes, {
    added: 1,
    removed: 0,
    renamed: 1,
  });
  // Swapping encrypted projections between versions must fail authentication, not create a false diff.
  await f.db
    .prepare(
      "UPDATE subscription_history SET output_ciphertext=? WHERE revision=3 AND subscription_id=?",
    )
    .bind(row!.output_ciphertext!, f.sub.id)
    .run();
  assert.equal((await f.save(3, f.input)).status, 503);
  assert.equal((await f.history()).items.length, 3);
});

test("output history follows the compiled script result instead of the candidate count", async (t) => {
  const f = await fixture(t);
  const recipe = await (
    await f.request("/recipes", "alice", "POST", {
      name: "Filtered output",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: "export default ctx => ({})",
        },
      },
    })
  ).json();
  f.env.RECIPE_RUNNER = async (_code, nodes) => {
    const ref = nodes[1].source_id + ":" + nodes[1].node_id;
    return {
      sdk_version: "1",
      target: "clash-meta",
      nodes: [{ ref, name: "Script label" }],
      groups: [
        {
          id: "main",
          name: "Main",
          type: "select",
          members: [{ kind: "node", ref }],
        },
      ],
      rules: [{ type: "MATCH", policy: { kind: "group", id: "main" } }],
    };
  };
  const result = await f.save(1, {
    ...f.input,
    script: { recipe_id: recipe.id, version: 1 },
  });
  assert.equal(result.status, 200, await result.clone().text());
  const entry = (await f.history()).items[0];
  assert.equal(entry.node_count, 1);
  assert.deepEqual(entry.node_changes, { added: 0, removed: 2, renamed: 1 });
});

test("0060 preserves populated encrypted history and first post-upgrade comparison remains unknown", async (t) => {
  const f = await fixture(t);
  // Reconstruct the true pre-0060 boundary: later budget triggers/view did not exist.
  const budgetObjects=await f.db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name='usage_content_totals' OR (type='trigger' AND name LIKE 'usage_content_%') ORDER BY CASE WHEN type='view' THEN 0 ELSE 1 END").all<{name:string;type:string;sql:string}>();
  for(const object of [...budgetObjects.results].reverse())
    await f.db.prepare("DROP "+object.type+" "+object.name).run();
  const before = await f.db
    .prepare("SELECT * FROM subscription_history WHERE subscription_id=?")
    .bind(f.sub.id)
    .first<any>();
  await f.db
    .prepare("ALTER TABLE subscription_history DROP COLUMN output_ciphertext")
    .run();
  await f.db
    .prepare("ALTER TABLE subscription_history DROP COLUMN node_changes")
    .run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0060_subscription_history_output.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  for(const object of budgetObjects.results) await f.db.prepare(object.sql).run();
  const after = await f.db
    .prepare("SELECT * FROM subscription_history WHERE subscription_id=?")
    .bind(f.sub.id)
    .first<any>();
  assert.equal(after.spec_ciphertext, before.spec_ciphertext);
  assert.equal(after.revision, before.revision);
  assert.equal(after.output_ciphertext, null);
  assert.equal(after.node_changes, null);
  assert.equal((await f.save(1, f.input)).status, 200);
  assert.equal((await f.history()).items[0].node_changes, null);
  assert.equal((await f.save(2, f.input)).status, 200);
  assert.deepEqual((await f.history()).items[0].node_changes, {
    added: 0,
    removed: 0,
    renamed: 0,
  });
});
