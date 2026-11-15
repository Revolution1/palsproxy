import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { recipePreviewSchema } from "@palsproxy/contracts";

test("real Worker script preview uses safe inputs, preserves renamed nodes and rechecks source access", async (t) => {
  const f = await circleFixture(t, { runtime: true, scriptExecution: true });
  const create = await f.request("/sources", "alice", "POST", {
    name: "Script source",
    kind: "manual",
    nodes: [
      {
        name: "Original",
        protocol: "ss",
        server: "secret.example.invalid",
        port: 443,
        password: "synthetic-secret",
        cipher: "aes-128-gcm",
      },
      { name: "Filtered", protocol: "ss", server: "other-secret.example.invalid", port: 443,
        password: "synthetic-filtered-secret", cipher: "aes-128-gcm" },
    ],
  });
  assert.equal(create.status, 201);
  const source = (await create.json()) as any;
  const script = `export default async function(ctx){await Promise.resolve();if('password' in ctx.nodes[0]||typeof fetch!=='undefined')throw Error('unsafe');const ref=ctx.nodes[0].ref;return {sdk_version:'1',target:'clash-meta',nodes:[{ref,name:'Renamed'}],groups:[{id:'main',name:'Main',type:'select',members:[{kind:'node',ref}]}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]}}`;
  const uploaded = await f.request("/recipes", "alice", "POST", {
    name: "Script preview",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "script", language: "javascript", source: script },
    },
  });
  assert.equal(uploaded.status, 201);
  const recipe = (await uploaded.json()) as any;
  const path = `/recipes/${recipe.id}/versions/1/preview`;
  const inputs = [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ];
  const response = await f.request(path, "alice", "POST", { inputs });
  assert.equal(response.status, 200, await response.clone().text());
  const data = recipePreviewSchema.parse(await response.json());
  assert.equal(data.nodes[0].name, "Renamed");
  assert.equal(data.diagnostics.candidate_count, 2);
  assert.equal(data.diagnostics.output_count, 1);
  assert.equal(data.diagnostics.removed[0].name, "Filtered");
  assert.deepEqual(data.diagnostics.renamed, [{ ref: data.nodes[0].ref, before: "Original", after: "Renamed" }]);
  assert(!JSON.stringify(data).includes("synthetic-filtered-secret"));
  assert(!JSON.stringify(data).includes("other-secret.example.invalid"));
  assert.equal(data.distribution_checked, false);
  assert(!JSON.stringify(data).includes("synthetic-secret"));
  assert(!JSON.stringify(data).includes("secret.example.invalid"));
  assert.equal((await f.request(path, "bob", "POST", { inputs })).status, 404);
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM source_ip_issues")
      .first<{ n: number }>())!.n,
    0,
  );
  assert.equal(
    (await f.db
      .prepare("SELECT COUNT(*) AS n FROM subscriptions")
      .first<{ n: number }>())!.n,
    0,
  );
  const appended = await f.request(
    "/recipes/" + recipe.id + "/versions",
    "alice",
    "POST",
    {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "script",
        language: "javascript",
        source: "export default ()=>{throw Error('synthetic-private-error')}",
      },
    },
    { "If-Match": '"1"' },
  );
  assert.equal(appended.status, 201);
  const failed = await f.request(
    `/recipes/${recipe.id}/versions/2/preview`,
    "alice",
    "POST",
    { inputs },
  );
  assert.equal(failed.status, 400);
  const failedText = await failed.text();
  assert(!failedText.includes("synthetic-private-error"));
  assert.equal(JSON.parse(failedText).error.code, "recipe_script_failed");
  const templateResponse = await f.request("/recipes", "alice", "POST", {
    name: "Script layout",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "template",
        format: "json",
        source: JSON.stringify({
          schema_version: 2,
          base: { "mixed-port": 7894 },
          bindings: {
            nodes: "script.nodes",
            groups: "script.groups",
            rules: "script.rules",
          },
        }),
      },
    },
  });
  assert.equal(templateResponse.status, 201);
  const template = await templateResponse.json();
  for (const [kind, id] of [["template", template.id], ["script", recipe.id]]) {
    const filtered = await f.request("/recipes?kind=" + kind, "alice");
    assert.equal(filtered.status, 200);
    const page = await filtered.json();
    assert.deepEqual(page.items.map((item: { id: string }) => item.id), [id]);
  }
  assert.equal((await f.request("/recipes?kind=invalid", "alice")).status, 400);
  const combinedPath = "/recipes/" + template.id + "/versions/1/preview";
  const combination = { inputs, script: { recipe_id: recipe.id, version: 1 } };
  const combined = await f.request(combinedPath, "alice", "POST", combination);
  assert.equal(combined.status, 200, await combined.clone().text());
  const composed = recipePreviewSchema.parse(await combined.json());
  assert.equal(composed.nodes[0].name, "Renamed");
  assert.deepEqual(composed.groups, data.groups);
  assert.deepEqual(composed.rules, data.rules);
  assert.deepEqual(composed.diagnostics, data.diagnostics);
  assert.equal(composed.settings["mixed-port"], 7894);
  assert(!JSON.stringify(composed).includes("synthetic-secret"));
  const key = await f.createKey("alice", ["recipes:read", "sources:read"], {
    ...f.policy,
    sources: { existing_ids: [source.id], allow_create: false },
    recipes: { existing_ids: [template.id], allow_create: false },
  });
  assert.notEqual(
    (await f.request(combinedPath, key.token, "POST", combination)).status,
    200,
  );
  const combinedFailure = await f.request(combinedPath, "alice", "POST", {
    ...combination,
    script: { recipe_id: recipe.id, version: 2 },
  });
  assert.equal(combinedFailure.status, 400);
  assert(!(await combinedFailure.text()).includes("synthetic-private-error"));
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM subscriptions").first("n"),
    0,
  );
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM source_ip_issues").first("n"),
    0,
  );
  const caps = (await (await f.request("/capabilities")).json()) as any;
  assert.deepEqual(caps.script_sdk_versions, ["1"]);
  await f.db
    .prepare(
      "UPDATE sources SET status='archived',revision=revision+1 WHERE id=?",
    )
    .bind(source.id)
    .run();
  assert.notEqual(
    (await f.request(path, "alice", "POST", { inputs })).status,
    200,
  );
});
