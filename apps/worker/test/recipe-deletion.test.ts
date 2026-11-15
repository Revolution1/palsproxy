import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { RecipeLifecycleRepository } from "../src/repositories/recipe-lifecycle.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
async function setup(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t);
  const result = await f.request(
    "/builtin-recipes/select-all/copies",
    "alice",
    "POST",
    { name: "Disposable asset", version: 1 },
  );
  assert.equal(result.status, 201);
  const asset = await result.json();
  const path = `/recipes/${asset.id}`;
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Input",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "test.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic",
        },
      ],
    })
  ).json();
  const input = {
    name: "Bound subscription",
    target: "clash-meta",
    inputs: [
      { source_id: source.id, required: true, selector: { mode: "all" } },
    ],
    template: { recipe_id: asset.id, version: 1 },
  };
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.alice.split("=")[1]),
    created_at: 100,
  };
  return { f, asset, path, input, p };
}
test("asset deletion blocks paused bindings and sharing, preserves independent copies, and replays deletion without recreating code", async (t) => {
  const { f, asset, path, input } = await setup(t);
  const original = await (
    await f.request(path + "/versions/1", "alice")
  ).json();
  assert.equal(
    (
      await f.request(path + "/versions", "alice", "POST", original.bundle, {
        "If-Match": '"1"',
      })
    ).status,
    201,
  );
  let review = await (await f.request(path + "/deletion", "alice")).json();
  assert.equal(review.version_count, 2);
  assert.equal(review.can_delete, true);
  assert.equal((await f.request(path + "/deletion", "bob")).status, 404);
  assert.equal(
    (await f.request(path, "bob", "DELETE", {}, { "If-Match": '"2"' })).status,
    404,
  );
  await f.request(
    path + "/sharing",
    "alice",
    "PUT",
    { published_version: 1 },
    { "If-Match": '"1"' },
  );
  const copy = await (
    await f.request(
      `/recipe-shares/${asset.id}/copies`,
      "bob",
      "POST",
      { name: "Independent copy", version: 1 },
      { "If-Match": '"2"' },
    )
  ).json();
  assert.equal(
    (await f.request(path, "alice", "DELETE", {}, { "If-Match": '"2"' }))
      .status,
    409,
  );
  await f.request(
    path + "/sharing",
    "alice",
    "PUT",
    { published_version: null },
    { "If-Match": '"2"' },
  );
  const subscription = await (
    await f.request("/subscriptions", "alice", "POST", input)
  ).json();
  await f.request(
    `/subscriptions/${subscription.id}/status`,
    "alice",
    "PUT",
    { status: "paused" },
    { "If-Match": '"1"' },
  );
  review = await (await f.request(path + "/deletion", "alice")).json();
  assert.equal(review.has_subscriptions, true);
  assert.equal(review.can_delete, false);
  assert.equal(
    (await f.request(path, "alice", "DELETE", {}, { "If-Match": '"2"' }))
      .status,
    409,
  );
  const saved = await (
    await f.request(`/subscriptions/${subscription.id}`, "alice")
  ).json();
  assert.equal(
    (
      await f.request(
        `/subscriptions/${subscription.id}`,
        "alice",
        "DELETE",
        {},
        { "If-Match": JSON.stringify(String(saved.revision)) },
      )
    ).status,
    200,
  );
  const headers = { "If-Match": '"2"', "Idempotency-Key": crypto.randomUUID() };
  assert.equal(
    (await f.request(path, "alice", "DELETE", {}, { "If-Match": '"1"' }))
      .status,
    409,
  );
  assert.equal(
    (await f.request(path, "alice", "DELETE", {}, headers)).status,
    200,
  );
  assert.equal(
    (await f.request(path, "alice", "DELETE", {}, headers)).status,
    200,
  );
  assert.equal((await f.request(path + "/versions/1", "alice")).status, 404);
  assert.equal(
    (await f.request(`/recipes/${copy.id}/versions/1`, "bob")).status,
    200,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM recipe_versions WHERE recipe_id=?")
      .bind(asset.id)
      .first("n"),
    0,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM recipe_deletion_guards")
      .first("n"),
    0,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT COUNT(*) n FROM audit_events WHERE action='recipe.deleted' AND resource_id=?",
      )
      .bind(asset.id)
      .first("n"),
    1,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  const op = spec.paths["/api/v1/recipes/{id}"].delete;
  assert(op.responses["200"]);
  assert(op.parameters.some((p: any) => p.name === "Idempotency-Key"));
  assert(op.parameters.some((p: any) => p.name === "If-Match"));
});

test("final deletion transaction rejects new bindings and key revocation without removing any versions", async (t) => {
  const { f, asset, path, input, p } = await setup(t),
    repo = new RecipeLifecycleRepository(f.db);
  assert.equal((await repo.deletion(p, asset.id)).can_delete, true);
  const sub = await f.request("/subscriptions", "alice", "POST", input);
  assert.equal(sub.status, 201);
  await assert.rejects(repo.remove(p, asset.id, 1), {
    code: "revision_conflict",
  });
  assert.equal((await f.request(path + "/versions/1", "alice")).status, 200);
  const key = await f.createKey("alice", ["recipes:read", "recipes:write"], {
    ...f.policy,
    recipes: { existing_ids: [asset.id], allow_create: false },
  });
  assert.equal(
    (await (await f.request(path + "/deletion", key.token)).json())
      .has_subscriptions,
    true,
  );
  const subData = await sub.json();
  await f.request(
    `/subscriptions/${subData.id}`,
    "alice",
    "DELETE",
    {},
    { "If-Match": '"1"' },
  );
  const headers = { "If-Match": '"1"', "Idempotency-Key": crypto.randomUUID() };
  assert.equal(
    (await f.request(path, key.token, "DELETE", {}, headers)).status,
    200,
  );
  assert.deepEqual(
    JSON.parse(
      (await f.db
        .prepare("SELECT resource_policy FROM api_keys WHERE id=?")
        .bind(key.key.id)
        .first("resource_policy")) as string,
    ).recipes.existing_ids,
    [],
  );
  assert.equal(
    (await f.request(path, key.token, "DELETE", {}, headers)).status,
    200,
  );
  await f.db
    .prepare("UPDATE api_keys SET scopes='[\"recipes:read\"]' WHERE id=?")
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request(path, key.token, "DELETE", {}, headers)).status,
    403,
  );
});

test("deletion migration preserves encrypted versions and guards direct SQL removal", async (t) => {
  const { f, asset, path, p } = await setup(t);
  const before = (await f.db.prepare("SELECT * FROM recipe_versions").all())
    .results;
  await f.db.exec("DROP TRIGGER recipe_versions_immutable_delete");
  await f.db.exec("DROP TABLE recipe_deletion_guards");
  await f.db.exec(
    "CREATE TRIGGER recipe_versions_immutable_delete BEFORE DELETE ON recipe_versions BEGIN SELECT RAISE(ABORT,'recipe_version_immutable'); END;",
  );
  const migration = await readFile(
    new URL(
      "../../../packages/database/migrations/0058_recipe_deletion.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(migration))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM recipe_versions").all()).results,
    before,
  );
  await assert.rejects(
    f.db
      .prepare("DELETE FROM recipe_versions WHERE recipe_id=?")
      .bind(asset.id)
      .run(),
    /recipe_version_immutable/,
  );
  assert.equal((await f.request(path + "/versions/1", "alice")).status, 200);
  await new RecipeLifecycleRepository(f.db).remove(p, asset.id, 1);
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM recipe_deletion_guards")
      .first("n"),
    0,
  );
});
