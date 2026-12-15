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
  assert.equal(operation["x-required-scope"], undefined);
  assert.equal(operation["x-additional-scope-conditions"], undefined);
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
test("preview checks both current recipe and source grants after preparation, including credential revocation", async (t) => {
  const f = await fixture(t),
    key = await f.createKey("alice");
  const p: Principal = {
    id: f.ids.alice,
    role: "member",
    kind: "key",
    hash: await digest(key.token),
    key_id: key.key.id,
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
  await f.request("/api-keys/" + key.key.id + "/revoke", "alice", "POST", {});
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
    { code: "not_found" },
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
  const key = await f.createKey("alice");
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
  const personal = await f.createKey("alice");
  assert.equal((await f.request("/subscriptions/preview", personal.token, "POST", input)).status, 200);
  for (const table of ["subscriptions", "source_ip_issues"])
    assert.equal(await f.db.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"), 0);
  const openapi = await (await f.request("/openapi.json")).json();
  assert.equal(openapi.paths["/api/v1/subscriptions/preview"].post["x-required-scope"], undefined);
});

test("client trials preserve upstream groups and identify incompatible nodes", async (t) => {
  const f = await fixture(t);
  const update = await f.request(
    `/sources/${f.source.id}/nodes`,
    "alice",
    "PUT",
    {
      nodes: [
        {
          name: "Safe name",
          protocol: "ss",
          server: "private.example.invalid",
          port: 443,
          cipher: "aes-128-gcm",
          password: "synthetic-never-output",
        },
        {
          name: "VLESS route",
          protocol: "vless",
          server: "other.example.invalid",
          port: 443,
          password: "123e4567-e89b-42d3-a456-426614174000",
          encryption: "none",
          security: "tls",
          sni: "other.example.invalid",
        },
        {
          name: "VLESS XHTTP",
          protocol: "vless",
          network: "xhttp",
          server: "xhttp.example.invalid",
          port: 443,
          password: "123e4567-e89b-42d3-a456-426614174001",
          sni: "xhttp.example.invalid",
        },
        {
          name: "ECH route",
          protocol: "trojan",
          server: "ech.example.invalid",
          port: 443,
          password: "synthetic-ech-secret",
          sni: "ech.example.invalid",
          ech_dns: {},
        },
        {
          name: "Fingerprint route",
          protocol: "anytls",
          server: "anytls.example.invalid",
          port: 443,
          password: "synthetic-never-output",
          sni: "anytls.example.invalid",
          client_fingerprint: "firefox",
        },
      ],
    },
    { "If-Match": '"1"' },
  );
  assert.equal(update.status, 200, await update.clone().text());
  const current = await (await f.request(`/sources/${f.source.id}`, "alice")).json();
  const metadata = await f.request(
    `/sources/${f.source.id}/nodes/${current.nodes[0].id}/metadata`,
    "alice",
    "PUT",
    { region: null, tags: ["altlayer-infra"] },
    { "If-Match": `"${current.revision}"` },
  );
  assert.equal(metadata.status, 200, await metadata.clone().text());
  await f.db.prepare(
    `UPDATE source_snapshots SET safe_nodes=json_set(safe_nodes,
      '$[0].upstream_groups',json_array('AI'), '$[1].upstream_groups',json_array('AI'),
      '$[1].upstream_routes',json_array(json_object('hostname','special.example','purpose','ai'))) WHERE id=?`,
  ).bind(current.snapshot_id).run();
  const surge = await f.request("/subscriptions/preview", "alice", "POST", {
    inputs: f.inputs,
    target: "surge",
  });
  assert.equal(surge.status, 200, await surge.clone().text());
  const result = await surge.json();
  assert.equal(result.target, "surge");
  assert.deepEqual(result.nodes.map((node: { name: string }) => node.name), ["Safe name", "Fingerprint route"]);
  assert.deepEqual(result.nodes[0].upstream_groups, ["AI"]);
  assert.deepEqual(result.nodes[0].tags, ["altlayer-infra"]);
  assert.equal(result.groups[1].name, "AI candidates");
  assert.deepEqual(result.diagnostics.upstream_routes, [{ hostname: "special.example", reason: "no_eligible_candidate" }]);
  assert.deepEqual(result.rules[0], { type: "DOMAIN", value: "special.example", policy: { kind: "builtin", name: "REJECT" } });
  assert.deepEqual(result.incompatible.map((n: { name: string; unsupported_option?: string }) => [n.name, n.unsupported_option]), [
    ["VLESS route", undefined], ["VLESS XHTTP", undefined], ["ECH route", "ECH"],
  ]);
  assert(!JSON.stringify(result).includes("synthetic-never-output"));
  const template = await f.request(`/recipes/${f.recipe.id}/versions/1/preview`, "alice", "POST", {
    inputs: f.inputs,
    target: "sing-box",
  });
  assert.equal(template.status, 200, await template.clone().text());
  const composed = await template.json();
  assert.equal(composed.target, "sing-box");
  assert.equal(composed.nodes.length, 4);
  assert.deepEqual(composed.incompatible.map((n: { name: string; unsupported_option?: string }) => [n.name, n.unsupported_option]), [
    ["VLESS XHTTP", "XHTTP"],
  ]);
  const saved = await f.request("/subscriptions", "alice", "POST", {
    name: "Mixed formats",
    inputs: f.inputs,
    target: "surge",
  });
  assert.equal(saved.status, 201, await saved.clone().text());
  const subscription = await saved.json();
  const differentFormat = await f.request(
    `/subscriptions/${subscription.id}/configuration-preview`,
    "alice",
    "POST",
    { target: "sing-box" },
  );
  assert.equal(differentFormat.status, 200, await differentFormat.clone().text());
  const configuration = await differentFormat.json();
  assert.equal(JSON.parse(configuration.json).outbounds.filter((node: { type: string }) => node.type === "vless").length, 1);
  assert.deepEqual(configuration.incompatible.map((n: { name: string; unsupported_option?: string }) => [n.name, n.unsupported_option]), [
    ["VLESS XHTTP", "XHTTP"],
  ]);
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

test("a shared purpose still protects its destination when a subscription selection excludes the whole declaring source", async (t) => {
  const f = await fixture(t);
  const corp = await (await f.request("/sources", "alice", "POST", {
    name: "Company", kind: "manual", nodes: [{ name: "Office", protocol: "trojan",
      server: "corp.example", sni: "corp.example", port: 443, password: "fixture" }],
  })).json();
  const hostname = "git.corp.example";
  const edit = { name: corp.name, sharing: corp.sharing, status: corp.status,
    purposes: [{ name: "Company Infra", hostname, tag: "office" }] };
  const patch = await f.request("/sources/" + corp.id, "alice", "PATCH", edit, { "If-Match": '"1"' });
  assert.equal(patch.status, 200, await patch.clone().text());
  const inputs = [...f.inputs, { source_id: corp.id, required: false, selector: { mode: "fixed" as const, node_ids: [crypto.randomUUID()] } }];
  const result = await new RecipePreviewService(f.env, f.p).builtin({ inputs, target: "clash-meta" });
  assert.equal(result.nodes.length, 1);
  assert.deepEqual(result.rules[0], { type: "DOMAIN", value: hostname, policy: { kind: "builtin", name: "REJECT" } });
  const output = await new SubscriptionOutput(f.env, f.p).generate(inputs, "192.0.2.1", true, undefined, undefined, undefined, "sing-box");
  assert.deepEqual(JSON.parse(output.text).route.rules[0], { domain: [hostname], action: "reject" });
  assert.deepEqual(output.source_ids, [f.source.id]);
});
