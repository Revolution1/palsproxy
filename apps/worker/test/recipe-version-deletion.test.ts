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
  const asset = await (
    await f.request("/builtin-recipes/select-all/copies", "alice", "POST", {
      name: "Versioned asset",
      version: 1,
    })
  ).json();
  const path = `/recipes/${asset.id}`,
    bundle = (await (await f.request(path + "/versions/1", "alice")).json())
      .bundle;
  for (const revision of [1, 2])
    assert.equal(
      (
        await f.request(path + "/versions", "alice", "POST", bundle, {
          "If-Match": JSON.stringify(String(revision)),
        })
      ).status,
      201,
    );
  return { f, asset, path, bundle };
}
test("version deletion preserves gaps and monotonic numbering, with explicit revisions and surviving navigation", async (t) => {
  const { f, asset, path, bundle } = await setup(t);
  const review = await (
    await f.request(path + "/versions/2/deletion", "alice")
  ).json();
  assert.equal(review.can_delete, true);
  assert.equal(review.revision, 3);
  assert.equal(review.remaining_version, 3);
  const headers = { "If-Match": '"3"', "Idempotency-Key": crypto.randomUUID() };
  const deleted = await f.request(
    path + "/versions/2",
    "alice",
    "DELETE",
    {},
    headers,
  );
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.deepEqual(await deleted.json(), { ok: true, remaining_version: 3 });
  assert.equal(
    (await f.request(path + "/versions/2", "alice", "DELETE", {}, headers))
      .status,
    200,
  );
  assert.equal((await f.request(path + "/versions/2", "alice")).status, 404);
  let first = await (await f.request(path + "/versions/1", "alice")).json();
  assert.equal(first.next_version, 3);
  assert.equal(first.revision, 4);
  let third = await (await f.request(path + "/versions/3", "alice")).json();
  assert.equal(third.previous_version, 1);
  assert.equal(third.next_version, null);
  assert.equal(
    (
      await f.request(path + "/versions", "alice", "POST", bundle, {
        "If-Match": '"3"',
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path + "/versions/3",
        "alice",
        "DELETE",
        {},
        { "If-Match": '"4"' },
      )
    ).status,
    200,
  );
  first = await (await f.request(path + "/versions/1", "alice")).json();
  assert.equal(first.latest_version, 1);
  assert.equal(first.next_version, null);
  assert.equal(first.revision, 5);
  const listed = (
    await (await f.request("/recipes", "alice")).json()
  ).items.find((item: any) => item.id === asset.id);
  assert.equal(listed.version, 1);
  assert.equal(listed.revision, 5);
  const versions = await (await f.request(path + "/versions", "alice")).json();
  assert.equal(versions.latest_version, 1);
  assert.deepEqual(
    versions.items.map((v: any) => v.version),
    [1],
  );
  assert.equal(
    (await (await f.request(path + "/versions/1/deletion", "alice")).json())
      .can_delete,
    false,
  );
  assert.equal(
    (
      await f.request(
        path + "/versions/1",
        "alice",
        "DELETE",
        {},
        { "If-Match": '"5"' },
      )
    ).status,
    409,
  );
  const next = await f.request(path + "/versions", "alice", "POST", bundle, {
    "If-Match": '"5"',
  });
  assert.equal(next.status, 201);
  const saved = await next.json();
  assert.equal(saved.version, 4);
  assert.equal(saved.revision, 6);
  assert.deepEqual(
    (await (await f.request(path + "/versions/4", "alice")).json()).bundle,
    bundle,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert(
    spec.paths["/api/v1/recipes/{id}/versions/{version}"].delete.responses[
      "200"
    ],
  );
});

test("only selected-version sharing and paused bindings block removal, final guards protect races", async (t) => {
  const { f, asset, path } = await setup(t);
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
  const sub = await (
    await f.request("/subscriptions", "alice", "POST", {
      name: "Keep version one",
      target: "clash-meta",
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
      template: { recipe_id: asset.id, version: 1 },
    })
  ).json();
  const link = await (
    await f.request(`/subscriptions/${sub.id}/link`, "alice")
  ).json();
  await f.request(
    path + "/sharing",
    "alice",
    "PUT",
    { published_version: 2 },
    { "If-Match": '"1"' },
  );
  assert.equal(
    (await (await f.request(path + "/versions/1/deletion", "alice")).json())
      .has_subscriptions,
    true,
  );
  assert.equal(
    (await (await f.request(path + "/versions/2/deletion", "alice")).json())
      .published_version,
    2,
  );
  assert.equal(
    (
      await f.request(
        path + "/versions/2",
        "alice",
        "DELETE",
        {},
        { "If-Match": '"3"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        path + "/versions/3",
        "alice",
        "DELETE",
        {},
        { "If-Match": '"3"' },
      )
    ).status,
    200,
  );
  assert.equal(
    (await f.dispatch(link.url, { method: "GET", headers: {} })).status,
    200,
  );
  assert.equal(
    (await f.request(`/recipe-shares/${asset.id}`, "bob")).status,
    200,
  );
  await f.request(
    `/subscriptions/${sub.id}/status`,
    "alice",
    "PUT",
    { status: "paused" },
    { "If-Match": '"1"' },
  );
  assert.equal(
    (
      await f.request(
        path + "/versions/1",
        "alice",
        "DELETE",
        {},
        { "If-Match": '"4"' },
      )
    ).status,
    409,
  );
  await f.request(
    path + "/sharing",
    "alice",
    "PUT",
    { published_version: null },
    { "If-Match": '"2"' },
  );
  const p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    },
    repo = new RecipeLifecycleRepository(f.db);
  assert.equal(
    (await repo.deletion(p, asset.id, "recipes:write", 2)).can_delete,
    true,
  );
  await f.request(
    path + "/sharing",
    "alice",
    "PUT",
    { published_version: 2 },
    { "If-Match": '"3"' },
  );
  await assert.rejects(repo.removeVersion(p, asset.id, 4, 2), {
    code: "revision_conflict",
  });
  assert.equal((await f.request(path + "/versions/2", "alice")).status, 200);
});

test("version deletion receipts recheck live key range while the asset survives", async (t) => {
  const { f, asset, path } = await setup(t);
  const key = await f.createKey("alice", ["recipes:read", "recipes:write"], {
    ...f.policy,
    recipes: { existing_ids: [asset.id], allow_create: false },
  });
  const headers = { "If-Match": '"3"', "Idempotency-Key": crypto.randomUUID() };
  assert.equal(
    (await f.request(path + "/versions/2", key.token, "DELETE", {}, headers))
      .status,
    200,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    (await f.request(path + "/versions/2", key.token, "DELETE", {}, headers))
      .status,
    409,
  );
  assert.equal(
    (await f.request(path + "/versions/1/deletion", key.token)).status,
    404,
  );
});

test("version sequence migration backfills existing uploads without changing ciphertext or bindings", async (t) => {
  const { f, path } = await setup(t);
  const before = (
    await f.db.prepare("SELECT * FROM recipe_versions ORDER BY version").all()
  ).results;
  await f.db.exec("ALTER TABLE recipes DROP COLUMN last_version");
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0059_recipe_version_sequence.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.equal(
    await f.db
      .prepare("SELECT last_version FROM recipes")
      .first("last_version"),
    3,
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM recipe_versions ORDER BY version").all())
      .results,
    before,
  );
  assert.equal((await f.request(path + "/versions/3", "alice")).status, 200);
});
