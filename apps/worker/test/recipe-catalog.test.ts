import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import {
  recipeVersionsSchema,
  recipeDependenciesSchema,
} from "@palsproxy/contracts";

async function setup(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t);
  const bundle = {
    sdk_version: "1",
    target: "clash-meta",
    payload: {
      kind: "template",
      format: "json",
      source: await readFile(
        new URL(
          "../../../packages/subscriptions/examples/template.json",
          import.meta.url,
        ),
        "utf8",
      ),
    },
  };
  const asset = await (
    await f.request("/recipes", "alice", "POST", { name: "Versions", bundle })
  ).json();
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Source",
      kind: "manual",
      nodes: [
        {
          name: "Node",
          protocol: "ss",
          server: "private.invalid",
          port: 443,
          password: "private-canary",
          cipher: "aes-128-gcm",
        },
      ],
    })
  ).json();
  const createSub = async (version: number, name = "Private subscription") => {
    const response = await f.request("/subscriptions", "alice", "POST", {
      name,
      target: "clash-meta",
      template: { recipe_id: asset.id, version },
      inputs: [
        { source_id: source.id, required: true, selector: { mode: "all" } },
      ],
    });
    assert.equal(response.status, 201, await response.clone().text());
    return response.json();
  };
  return { f, asset, bundle, createSub };
}
test("asset version and dependency catalog shares live authorization and counts fixed bindings without disclosing inputs", async (t) => {
  const { f, asset, bundle, createSub } = await setup(t);
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"1"' },
      )
    ).status,
    201,
  );
  const a = await createSub(1, "Old binding"),
    b = await createSub(2, "New binding");
  assert.equal(
    (
      await f.request(
        `/subscriptions/${a.id}/status`,
        "alice",
        "PUT",
        { status: "paused" },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const versions = `/recipes/${asset.id}/versions`,
    dependencies = `/recipes/${asset.id}/dependencies`;
  const catalog = recipeVersionsSchema.parse(
    await (await f.request(versions, "alice")).json(),
  );
  assert.equal(catalog.latest_version, 2);
  assert.deepEqual(
    catalog.items.map((v) => [v.version, v.subscription_count]),
    [
      [2, 1],
      [1, 1],
    ],
  );
  const all = recipeDependenciesSchema.parse(
    await (await f.request(dependencies, "alice")).json(),
  );
  assert.equal(all.items.length, 2);
  const older = recipeDependenciesSchema.parse(
    await (await f.request(dependencies + "?version=1", "alice")).json(),
  );
  assert.equal(older.items[0].id, a.id);
  assert.equal(older.items[0].status, "paused");
  assert.deepEqual(older.items[0].bindings, [{ kind: "template", version: 1 }]);
  assert(!JSON.stringify(all).includes("private-canary"));
  assert(!JSON.stringify(all).includes("private.invalid"));
  assert(!JSON.stringify(all).includes("inputs"));
  for (const who of ["bob", "owner"])
    for (const path of [versions, dependencies])
      assert.equal((await f.request(path, who)).status, 404);
  const key = await f.createKey("alice", ["recipes:read"], {
    ...f.policy,
    recipes: { existing_ids: [asset.id], allow_create: false },
    subscriptions: { existing_ids: [a.id], allow_create: false },
  });
  assert(
    recipeVersionsSchema
      .parse(await (await f.request(versions, key.token)).json())
      .items.every((v) => v.subscription_count === null),
  );
  assert.equal((await f.request(dependencies, key.token)).status, 403);
  await f.db
    .prepare("UPDATE api_keys SET scopes=? WHERE id=?")
    .bind(JSON.stringify(["recipes:read", "subscriptions:read"]), key.key.id)
    .run();
  assert.deepEqual(
    recipeVersionsSchema
      .parse(await (await f.request(versions, key.token)).json())
      .items.map((v) => v.subscription_count),
    [0, 1],
  );
  assert.deepEqual(
    recipeDependenciesSchema
      .parse(await (await f.request(dependencies, key.token)).json())
      .items.map((s) => s.id),
    [a.id],
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.subscriptions.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal(
    recipeDependenciesSchema.parse(
      await (await f.request(dependencies, key.token)).json(),
    ).items.length,
    0,
  );
  await f.db
    .prepare(
      "UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.recipes.existing_ids',json('[]')) WHERE id=?",
    )
    .bind(key.key.id)
    .run();
  assert.equal((await f.request(versions, key.token)).status, 404);
  assert.equal((await f.request(dependencies, key.token)).status, 404);
  for (const path of [
    versions + "?cursor=bad",
    dependencies + "?cursor=bad",
    dependencies + "?version=0",
    dependencies + "?version=9007199254740992",
  ])
    assert.equal((await f.request(path, "alice")).status, 400);
  assert.equal(
    (await f.request(dependencies + "?version=3", "alice")).status,
    404,
  );
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert.equal(
    spec.paths["/api/v1/recipes/{id}/versions"].get.responses["200"].content[
      "application/json"
    ].schema.$ref,
    "#/components/schemas/RecipeVersions",
  );
  assert.equal(
    spec.paths["/api/v1/recipes/{id}/dependencies"].get.responses["200"]
      .content["application/json"].schema.$ref,
    "#/components/schemas/RecipeDependencies",
  );
  assert.equal(
    (await (await f.request(`/subscriptions/${b.id}`, "alice")).json()).template
      .version,
    2,
  );
});
test("full version and dependency pagination remains stable after uploads and new bindings", async (t) => {
  const { f, asset, bundle, createSub } = await setup(t);
  for (let version = 1; version < 53; version++)
    assert.equal(
      (
        await f.request(
          `/recipes/${asset.id}/versions`,
          "alice",
          "POST",
          bundle,
          { "If-Match": `"${version}"` },
        )
      ).status,
      201,
    );
  const read = async (cursor = "") =>
    recipeVersionsSchema.parse(
      await (
        await f.request(
          `/recipes/${asset.id}/versions` + (cursor ? "?cursor=" + cursor : ""),
          "alice",
        )
      ).json(),
    );
  const first = await read();
  assert.equal(first.items.length, 50);
  assert.equal(first.latest_version, 53);
  assert.equal(first.next_cursor, "4");
  assert.equal(
    (
      await f.request(
        `/recipes/${asset.id}/versions`,
        "alice",
        "POST",
        bundle,
        { "If-Match": '"53"' },
      )
    ).status,
    201,
  );
  const second = await read(first.next_cursor!);
  assert.deepEqual(
    second.items.map((v) => v.version),
    [3, 2, 1],
  );
  assert.equal(second.latest_version, 54);
  assert.equal(second.next_cursor, null);
  // Advance only this isolated fixture’s rate-limit windows between setup batches.
  await f.db.prepare("UPDATE auth_rate_limits SET window_start=0").run();
  // Pagination requires a deliberately larger site allowance than production defaults.
  await f.db.prepare("UPDATE usage_policy SET subscriptions_per_member=100").run();
  for (let i = 0; i < 51; i++) await createSub((i % 2) + 1, "Dependent " + i);
  const path = `/recipes/${asset.id}/dependencies`;
  const one = recipeDependenciesSchema.parse(
    await (await f.request(path, "alice")).json(),
  );
  assert.equal(one.items.length, 50);
  assert(one.next_cursor);
  const two = recipeDependenciesSchema.parse(
    await (
      await f.request(path + "?cursor=" + one.next_cursor, "alice")
    ).json(),
  );
  assert.equal(two.items.length, 1);
  assert.equal(two.next_cursor, null);
  assert.equal(new Set([...one.items, ...two.items].map((s) => s.id)).size, 51);
  assert.equal(
    (await read()).items.find((v) => v.version === 1),
    undefined,
  );
  const tail = await read("3");
  assert.deepEqual(
    tail.items.map((v) => [v.version, v.subscription_count]),
    [
      [2, 25],
      [1, 26],
    ],
  );
});
