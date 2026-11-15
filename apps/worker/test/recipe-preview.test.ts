import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { digest } from "../src/services/setup.ts";
import { RecipeService } from "../src/services/recipes.ts";
import { RecipePreviewService } from "../src/services/recipe-preview.ts";
import { RecipePreviewRepository } from "../src/repositories/recipe-preview.ts";
import { SubscriptionOutput } from "../src/services/subscription-output.ts";
import type { Principal } from "../src/services/principal.ts";
import { keyPolicySchema } from "@palsproxy/contracts";
async function fixture(t: Parameters<typeof circleFixture>[0]) {
  const f = await circleFixture(t),
    p: Principal = {
      id: f.ids.alice,
      role: "member",
      kind: "session",
      hash: await digest(f.cookies.alice.split("=")[1]),
      created_at: 100,
    };
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Preview input",
      kind: "manual",
      nodes: [
        {
          name: "Safe name",
          protocol: "ss",
          server: "private.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-never-output",
        },
      ],
    })
  ).json();
  const template = await readFile(
    new URL(
      "../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const recipe = await new RecipeService(f.env, p).create(
    {
      name: "Preview template",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: { kind: "template", format: "json", source: template },
      },
    },
    crypto.randomUUID(),
  );
  const inputs = [
    {
      source_id: source.id,
      required: true,
      selector: { mode: "all" as const },
    },
  ];
  return { ...f, p, source, recipe, inputs };
}
test("real-source template preview is redacted, has no distribution side effects and rejects changed snapshots", async (t) => {
  const f = await fixture(t),
    preview = await new RecipePreviewService(f.env, f.p).preview(
      f.recipe.id,
      1,
      { inputs: f.inputs },
    );
  const http = await f.request(
    `/recipes/${f.recipe.id}/versions/1/preview`,
    "alice",
    "POST",
    { inputs: f.inputs },
  );
  assert.equal(http.status, 200);
  assert.equal(http.headers.get("cache-control"), "no-store");
  assert.deepEqual(await http.json(), preview);
  const api = await (await f.request("/openapi.json")).json();
  const operation =
    api.paths["/api/v1/recipes/{id}/versions/{version}/preview"].post;
  assert(operation.requestBody);
  assert.equal(operation["x-required-scope"], "recipes:read");
  assert(operation["x-additional-scope-conditions"]["sources:read"]);
  assert.equal(preview.nodes.length, 1);
  assert.equal(preview.nodes[0].name, "Safe name");
  assert.equal(preview.distribution_checked, false);
  const json = JSON.stringify(preview);
  for (const secret of [
    "synthetic-never-output",
    "private.example.invalid",
    "password",
    "server",
  ])
    assert(!json.includes(secret));
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  assert.equal(
    await f.db.prepare("SELECT count(*) AS n FROM subscriptions").first("n"),
    0,
  );
  const prepared = await new SubscriptionOutput(f.env, f.p).prepare(f.inputs);
  await f.db
    .prepare("UPDATE sources SET revision=revision+1 WHERE id=?")
    .bind(f.source.id)
    .run();
  await assert.rejects(
    new RecipePreviewRepository(f.env.DB).assertCurrent(
      f.p,
      f.recipe.id,
      1,
      prepared.candidates,
      prepared.managed,
    ),
    { code: "revision_conflict" },
  );
  const script = await new RecipeService(f.env, f.p).create(
    {
      name: "No execution",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: "while(true){}",
        },
      },
    },
    crypto.randomUUID(),
  );
  await assert.rejects(
    new RecipePreviewService(f.env, f.p).preview(script.id, 1, {
      inputs: f.inputs,
    }),
    { code: "recipe_execution_unavailable" },
  );
});
test("preview checks both current recipe and source grants after preparation, including source scope revocation", async (t) => {
  const f = await fixture(t),
    key = await f.createKey("alice", ["recipes:read", "sources:read"], {
      ...f.policy,
      recipes: { existing_ids: [f.recipe.id], allow_create: false },
      sources: { existing_ids: [f.source.id], allow_create: false },
    });
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
    scopes: ["recipes:read", "sources:read"],
    policy: keyPolicySchema.parse({
      ...f.policy,
      recipes: { existing_ids: [f.recipe.id], allow_create: false },
      sources: { existing_ids: [f.source.id], allow_create: false },
    }),
    created_at: 100,
  };
  assert.equal(
    (
      await new RecipePreviewService(f.env, p).preview(f.recipe.id, 1, {
        inputs: f.inputs,
      })
    ).nodes.length,
    1,
  );
  const prepared = await new SubscriptionOutput(f.env, p).prepare(f.inputs);
  await f.db
    .prepare("UPDATE api_keys SET scopes='[\"recipes:read\"]' WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(
    new RecipePreviewRepository(f.env.DB).assertCurrent(
      p,
      f.recipe.id,
      1,
      prepared.candidates,
      prepared.managed,
    ),
    { code: "revision_conflict" },
  );
  await assert.rejects(
    new RecipePreviewService(f.env, p).preview(f.recipe.id, 1, {
      inputs: f.inputs,
    }),
    { code: "revision_conflict" },
  );
});

test("combined preview preserves the script draft and rechecks both pinned assets", async (t) => {
  const f = await fixture(t);
  const recipes = new RecipeService(f.env, f.p);
  const script = await recipes.create(
    {
      name: "Processing",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "script",
          language: "javascript",
          source: "export default () => ({})",
        },
      },
    },
    crypto.randomUUID(),
  );
  const template = await recipes.create(
    {
      name: "Draft layout",
      bundle: {
        sdk_version: "1",
        target: "clash-meta",
        payload: {
          kind: "template",
          format: "json",
          source: JSON.stringify({
            schema_version: 2,
            base: { "mixed-port": 7893 },
            bindings: {
              nodes: "script.nodes",
              groups: "script.groups",
              rules: "script.rules",
            },
          }),
        },
      },
    },
    crypto.randomUUID(),
  );
  f.env.RECIPE_RUNNER = async (_code, nodes) => {
    const ref = nodes[0].source_id + ":" + nodes[0].node_id;
    return {
      sdk_version: "1",
      target: "clash-meta",
      nodes: [{ ref, name: "Script choice" }],
      groups: [
        {
          id: "daily",
          name: "Daily",
          type: "select",
          members: [{ kind: "node", ref }],
        },
      ],
      rules: [{ type: "MATCH", policy: { kind: "group", id: "daily" } }],
    };
  };
  const input = {
    inputs: f.inputs,
    script: { recipe_id: script.id, version: 1 },
  };
  const preview = await new RecipePreviewService(f.env, f.p).preview(
    template.id,
    1,
    input,
  );
  assert.equal(preview.nodes[0].name, "Script choice");
  assert.equal(preview.settings["mixed-port"], 7893);
  assert.equal(preview.distribution_checked, false);
  const runner = f.env.RECIPE_RUNNER;
  f.env.RECIPE_RUNNER = async (code, nodes) => {
    const result = await runner!(code, nodes);
    await f.db
      .prepare("UPDATE recipes SET owner_id=? WHERE id=?")
      .bind(f.ids.bob, script.id)
      .run();
    return result;
  };
  await assert.rejects(
    new RecipePreviewService(f.env, f.p).preview(template.id, 1, input),
    { code: "revision_conflict" },
  );
});

test("built-in preview preserves subscription selection and aliases without credentials, writes or recipe scopes", async (t) => {
  const f = await fixture(t);
  const detail = await (await f.request(`/sources/${f.source.id}`, "alice")).json();
  const missing = crypto.randomUUID();
  const input = { inputs: [
    { ...f.inputs[0], output_aliases: { [detail.nodes[0].id]: "My alias" } },
    { source_id: missing, required: false, selector: { mode: "all" } },
  ] };
  const key = await f.createKey("alice", ["sources:read"], {
    ...f.policy, sources: { existing_ids: [f.source.id, missing], allow_create: false },
  });
  for (const who of ["alice", key.token]) {
    const response = await f.request("/subscriptions/preview", who, "POST", input);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const preview = await response.json();
    assert.equal(preview.nodes[0].name, "My alias");
    assert.equal(preview.groups[0].name, "PalsProxy");
    assert.deepEqual(preview.groups[0].members, [{ kind: "node", ref: preview.nodes[0].ref }]);
    assert.deepEqual(preview.omitted, [{ source_id: missing, reason: "source_unavailable" }]);
    assert.equal(preview.distribution_checked, false);
    assert.deepEqual(preview.diagnostics, { candidate_count: 1, output_count: 1, removed: [], renamed: [] });
    for (const secret of ["synthetic-never-output", "private.example.invalid", "password", "server", "recipe_id"])
      assert(!JSON.stringify(preview).includes(secret));
  }
  assert.notEqual((await f.request("/subscriptions/preview", "bob", "POST", { inputs: f.inputs })).status, 200);
  assert.equal((await f.request("/subscriptions/preview", "alice", "POST", { ...input, template: null })).status, 400);
  const wrongScope = await f.createKey("alice", ["subscriptions:read"]);
  assert.equal((await f.request("/subscriptions/preview", wrongScope.token, "POST", input)).status, 403);
  for (const table of ["subscriptions", "source_ip_issues"])
    assert.equal(await f.db.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"), 0);
  const openapi = await (await f.request("/openapi.json")).json();
  assert.equal(openapi.paths["/api/v1/subscriptions/preview"].post["x-required-scope"], "sources:read");
});

test("built-in final guards reject revoked source grants and sessions without a recipe binding", async (t) => {
  const f = await fixture(t);
  const prepared = await new SubscriptionOutput(f.env, f.p).prepare(f.inputs);
  const repo = new RecipePreviewRepository(f.env.DB);
  await repo.assertCurrent(f.p, null, null, prepared.candidates, prepared.managed);
  await f.db.prepare("UPDATE sources SET revision=revision+1 WHERE id=?").bind(f.source.id).run();
  await assert.rejects(repo.assertCurrent(f.p, null, null, prepared.candidates, prepared.managed), { code: "revision_conflict" });
  const next = await new SubscriptionOutput(f.env, f.p).prepare(f.inputs);
  await f.db.prepare("UPDATE sessions SET revoked_at=1 WHERE token_hash=?").bind(f.p.hash).run();
  await assert.rejects(repo.assertCurrent(f.p, null, null, next.candidates, next.managed), { code: "revision_conflict" });
});
