import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { RecipeService } from "../src/services/recipes.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";
const bundle = {
  sdk_version: "1",
  target: "clash-meta",
  payload: {
    kind: "script",
    language: "javascript",
    source: "export default ctx => ({nodes:ctx.nodes});",
    parameterDefinitions: {
      label: {
        type: "string",
        label: "Group",
        default: "Friends",
        required: false,
      },
    },
  },
};
async function setup(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t);
  const r = await f.request("/recipes", "alice", "POST", {
    name: "Shared logic",
    bundle,
  });
  assert.equal(r.status, 201, await r.clone().text());
  return { f, asset: await r.json() };
}

test("recipe sharing is explicit and pinned, copies are private and independent, receipts survive withdrawal without recreating copies", async (t) => {
  const { f, asset } = await setup(t),
    policy = `/recipes/${asset.id}/sharing`,
    shared = `/recipe-shares/${asset.id}`;
  const initial = await (await f.request(policy, "alice")).json();
  assert.equal(initial.published_version, null);
  assert.equal(initial.revision, 1);
  assert.equal((await f.request(shared, "bob")).status, 404);
  assert.equal(
    (
      await f.request(
        policy,
        "owner",
        "PUT",
        { published_version: 1 },
        { "If-Match": '"1"' },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await f.request(
        policy,
        "alice",
        "PUT",
        { published_version: 1 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const detail = await (await f.request(shared, "bob")).json();
  assert.equal(detail.version, 1);
  assert.equal(detail.author.id, f.ids.alice);
  assert.deepEqual(detail.bundle, bundle);
  assert.equal(detail.share_revision, 2);
  assert(!JSON.stringify(detail).includes("email"));
  assert.equal(
    (await f.request(`/recipes/${asset.id}/versions/1`, "bob")).status,
    404,
  );
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        {
          ...bundle,
          payload: {
            ...bundle.payload,
            source: "export default () => ({nodes:[]});",
          },
        },
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  assert.equal((await (await f.request(shared, "bob")).json()).version, 1);
  assert.equal(
    (await (await f.request(shared, "bob")).json()).latest_version,
    1,
  );
  const key = crypto.randomUUID(),
    headers = { "If-Match": '"2"', "Idempotency-Key": key },
    input = { name: "My copy", version: 1 };
  const response = await f.request(
    shared + "/copies",
    "bob",
    "POST",
    input,
    headers,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const copy = await response.json();
  assert.notEqual(copy.id, asset.id);
  assert.equal(copy.version, 1);
  assert.deepEqual(
    (await (await f.request(`/recipes/${copy.id}/versions/1`, "bob")).json())
      .bundle,
    bundle,
  );
  assert.equal(
    (await (await f.request(`/recipes/${copy.id}/sharing`, "bob")).json())
      .published_version,
    null,
  );
  assert.equal(
    (
      await f.request(
        policy,
        "alice",
        "PUT",
        { published_version: null },
        { "If-Match": '"2"' },
      )
    ).status,
    200,
  );
  assert.equal((await f.request(shared, "bob")).status, 404);
  assert.equal(
    (
      await f.request(shared + "/copies", "bob", "POST", input, {
        "If-Match": '"2"',
      })
    ).status,
    404,
  );
  assert.deepEqual(
    await (
      await f.request(shared + "/copies", "bob", "POST", input, headers)
    ).json(),
    copy,
  );
  assert.equal(
    (await f.request(`/recipes/${copy.id}/versions/1`, "bob")).status,
    200,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) n FROM recipes WHERE owner_id=?")
        .bind(f.ids.bob)
        .first<{ n: number }>()
    )?.n,
    1,
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) n FROM subscriptions")
        .first<{ n: number }>()
    )?.n,
    0,
  );
  assert.equal(
    (await (await f.request(`/recipes/${asset.id}/versions/2`, "alice")).json())
      .latest_version,
    2,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert(spec.paths["/api/v1/recipe-shares/{id}/copies"].post.responses["201"]);
});

test("shared code and copying enforce live key read/write ranges and creator status", async (t) => {
  const { f, asset } = await setup(t),
    shared = `/recipe-shares/${asset.id}`;
  await f.request(
    `/recipes/${asset.id}/sharing`,
    "alice",
    "PUT",
    { published_version: 1 },
    { "If-Match": '"1"' },
  );
  const key = await f.createKey("bob", ["recipes:read", "recipes:write"], {
    ...f.policy,
    recipes: { existing_ids: [asset.id], allow_create: true },
  });
  assert.equal(
    (await (await f.request("/recipe-shares", key.token)).json()).items.length,
    1,
  );
  assert.equal((await f.request(shared, key.token)).status, 200);
  const copied = await f.request(
    shared + "/copies",
    key.token,
    "POST",
    { name: "Key copy", version: 1 },
    { "If-Match": '"2"' },
  );
  assert.equal(copied.status, 201, await copied.clone().text());
  const copy = await copied.json();
  assert.equal(
    (await f.request(`/recipes/${copy.id}/versions/1`, key.token)).status,
    200,
  );
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["recipes:write"]), key.key.id)
    .run();
  assert.equal((await f.request(shared, key.token)).status, 403);
  assert.equal(
    (
      await f.request(
        shared + "/copies",
        key.token,
        "POST",
        { name: "Denied", version: 1 },
        { "If-Match": '"2"' },
      )
    ).status,
    404,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET scopes=?,resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(JSON.stringify(["recipes:read", "recipes:write"]), key.key.id)
    .run();
  assert.equal(
    (await (await f.request("/recipe-shares", key.token)).json()).items.length,
    0,
  );
  assert.equal((await f.request(shared, key.token)).status, 404);
  await f.db
    .prepare("UPDATE members SET status='suspended' WHERE id=?")
    .bind(f.ids.alice)
    .run();
  assert.equal((await f.request(shared, "bob")).status, 404);
  assert.equal(
    (await (await f.request("/recipe-shares", "bob")).json()).items.length,
    0,
  );
});

test("sharing withdrawal between read and copy transaction rolls back the private asset", async (t) => {
  const { f, asset } = await setup(t);
  await f.request(
    `/recipes/${asset.id}/sharing`,
    "alice",
    "PUT",
    { published_version: 1 },
    { "If-Match": '"1"' },
  );
  const p: Principal = {
    id: f.ids.bob,
    role: "member",
    kind: "session",
    hash: await digest(f.cookies.bob.split("=")[1]),
    created_at: Math.floor(Date.now() / 1000),
  };
  const check = { id: asset.id, revision: 2, version: 1 };
  await f.request(
    `/recipes/${asset.id}/sharing`,
    "alice",
    "PUT",
    { published_version: null },
    { "If-Match": '"2"' },
  );
  await assert.rejects(
    new RecipeService(f.env, p).persistNew(
      { name: "Race copy", bundle: bundle as any },
      async () => {},
      check,
    ),
    { code: "revision_conflict" },
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) n FROM recipes WHERE owner_id=?")
        .bind(f.ids.bob)
        .first<{ n: number }>()
    )?.n,
    0,
  );
});

test("sharing migration backfills private policy without changing encrypted versions and initializes later uploads", async (t) => {
  const { f, asset } = await setup(t);
  const before = (await f.db.prepare("SELECT * FROM recipe_versions").all())
    .results;
  await f.db.prepare("DROP TRIGGER recipe_share_initialize").run();
  await f.db.prepare("DROP TABLE recipe_shares").run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0057_recipe_sharing.sql",
      import.meta.url,
    ),
    "utf8",
  );
  for (const statement of migrationStatements(sql))
    await f.db.prepare(statement).run();
  assert.deepEqual(
    (await f.db.prepare("SELECT * FROM recipe_versions").all()).results,
    before,
  );
  const policy = await (
    await f.request(`/recipes/${asset.id}/sharing`, "alice")
  ).json();
  assert.equal(policy.published_version, null);
  assert.equal(policy.revision, 1);
  const newAsset = await (
    await f.request("/recipes", "bob", "POST", {
      name: "After migration",
      bundle,
    })
  ).json();
  assert.equal(
    (await (await f.request(`/recipes/${newAsset.id}/sharing`, "bob")).json())
      .published_version,
    null,
  );
});

test("shared catalog filters before pagination and never includes private uploads", async (t) => {
  const { f, asset } = await setup(t);
  for (let i = 0; i < 51; i++) {
    if (i % 20 === 0)
      await f.db.prepare("UPDATE auth_rate_limits SET window_start=0").run();
    const response = await f.request("/recipes", "alice", "POST", {
      name: "Published " + i,
      bundle,
    });
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.equal(
      (
        await f.request(
          `/recipes/${created.id}/sharing`,
          "alice",
          "PUT",
          { published_version: 1 },
          { "If-Match": '"1"' },
        )
      ).status,
      200,
    );
  }
  const read = async (cursor = "") =>
    (
      await f.request(
        "/recipe-shares?kind=script" + (cursor ? "&cursor=" + cursor : ""),
        "bob",
      )
    ).json();
  const first = await read();
  assert.equal(first.items.length, 50);
  assert(first.next_cursor);
  const second = await read(first.next_cursor);
  assert.equal(second.items.length, 1);
  assert.equal(second.next_cursor, null);
  assert.equal(
    new Set([...first.items, ...second.items].map((r: any) => r.id)).size,
    51,
  );
  assert(
    ![...first.items, ...second.items].some((r: any) => r.id === asset.id),
  );
  assert.equal(
    (await (await f.request("/recipe-shares?kind=template", "bob")).json())
      .items.length,
    0,
  );
  assert.equal(
    (await f.request("/recipe-shares?kind=unknown", "bob")).status,
    400,
  );
  assert.equal(
    (await f.request("/recipe-shares?cursor=bad", "bob")).status,
    400,
  );
});
