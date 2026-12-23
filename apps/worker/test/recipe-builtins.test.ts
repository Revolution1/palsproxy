import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";

test("built-in catalog is versioned, private copies are idempotent and real template/script output works", async (t) => {
  const f = await circleFixture(t, { runtime: true, scriptExecution: true });
  const catalog = await f.request("/builtin-recipes", "alice");
  assert.equal(catalog.status, 200);
  const entries = (await catalog.json()).items;
  assert.equal(entries.length, 4);
  assert(entries.every((item: any) => !("bundle" in item)));
  assert.equal(
    (await (await f.request("/builtin-recipes?kind=script", "alice")).json())
      .items.length,
    2,
  );
  assert.equal(
    (await f.request("/builtin-recipes?kind=unknown", "alice")).status,
    400,
  );
  assert.equal(
    (await f.request("/builtin-recipes/select-all/versions/3", "alice")).status,
    404,
  );
  assert.equal(
    (await f.request("/builtin-recipes/select-all/versions/1.5", "alice"))
      .status,
    400,
  );
  assert.equal(entries.find((item:any) => item.slug === "name-filter").version, 2);
  assert.equal(entries.find((item:any) => item.slug === "smart-routing").version, 4);
  const v3 = await f.request("/builtin-recipes/smart-routing/versions/3", "alice");
  const { smartRoutingV3 } = await import("../src/catalog/smart-routing-v3.ts");
  const previousPayload = (await v3.json()).bundle.payload;
  assert.equal(previousPayload.source, smartRoutingV3);
  assert.equal(previousPayload.parameterDefinitions.binance, undefined);
  assert.equal(previousPayload.parameterDefinitions.openai.enum.includes("MY"), false);
  const v4 = await f.request("/builtin-recipes/smart-routing/versions/4", "alice");
  const regions = (await v4.json()).bundle.payload.parameterDefinitions.binance.enum;
  assert(regions.includes("MY") && regions.includes("AR"));
  const v2 = await f.request("/builtin-recipes/smart-routing/versions/2", "alice");
  const { smartRoutingV2 } = await import("../src/catalog/smart-routing-v2.ts");
  assert.equal((await v2.json()).bundle.payload.source, smartRoutingV2);
  const previous = await f.request("/builtin-recipes/smart-routing/versions/1", "alice");
  assert.equal(previous.status, 200);
  const { smartRoutingV1 } = await import("../src/catalog/smart-routing-v1.ts");
  assert.equal((await previous.json()).bundle.payload.source, smartRoutingV1);
  const first = await (await f.request("/builtin-recipes/select-all/versions/1", "alice")).json();
  assert.equal(first.bundle.payload.format, "json");
  const copies: Record<string, any> = {};
  for (const entry of entries) {
    const route = `/builtin-recipes/${entry.slug}/copies`,
      headers = { "Idempotency-Key": crypto.randomUUID() },
      input = { name: entry.name.en, version: entry.version };
    const result = await f.request(route, "alice", "POST", input, headers);
    assert.equal(result.status, 201, await result.clone().text());
    copies[entry.slug] = await result.json();
    assert.deepEqual(
      await (await f.request(route, "alice", "POST", input, headers)).json(),
      copies[entry.slug],
    );
    assert.equal(
      (
        await f.request(
          route,
          "alice",
          "POST",
          { ...input, name: "Changed" },
          headers,
        )
      ).status,
      409,
    );
    const original = await (
      await f.request(`/builtin-recipes/${entry.slug}/versions/${entry.version}`, "alice")
    ).json();
    const copy = await (
      await f.request(`/recipes/${copies[entry.slug].id}/versions/1`, "alice")
    ).json();
    assert.deepEqual(copy.bundle, original.bundle);
    assert.equal(
      (await f.request(`/recipes/${copy.id}/versions/1`, "bob")).status,
      404,
    );
    assert.equal(
      (await (await f.request(`/recipes/${copy.id}/sharing`, "alice")).json())
        .published_version,
      null,
    );
  }
  assert.equal(
    await f.db.prepare("SELECT COUNT(*) AS n FROM subscriptions").first("n"),
    0,
  );
  const source = await (
    await f.request("/sources", "alice", "POST", {
      name: "Candidates",
      kind: "manual",
      nodes: ["Tokyo", "Paris"].map((name, index) => ({
        name,
        protocol: "ss",
        server: "test.invalid",
        port: 443 + index,
        cipher: "aes-128-gcm",
        password: "synthetic",
      })),
    })
  ).json();
  const inputs = [
    { source_id: source.id, required: true, selector: { mode: "all" } },
  ];
  const smart = await f.request(`/recipes/${copies["smart-routing"].id}/versions/1/preview`, "alice", "POST", {
    inputs, params: {netflix:"JP",binance:"FR"},
  });
  assert.equal(smart.status, 200, await smart.clone().text());
  const result = await smart.json();
  assert.deepEqual(result.groups.find((g: {id:string})=>g.id==="binance").members,
    [{kind:"node",ref:result.nodes.find((n: {region:string})=>n.region==="FR").ref}]);
  assert.deepEqual(result.groups.find((g: {id:string})=>g.id==="service-netflix").members,
    [{kind:"node",ref:result.nodes.find((n: {region:string})=>n.region==="JP").ref}]);
  const standalone = await f.request(`/recipes/${copies['select-all'].id}/versions/1/preview`, 'alice', 'POST', {inputs, params: {port: 7891}});
  assert.equal(standalone.status,200,await standalone.clone().text());
  const manual = await standalone.json();
  assert.equal(manual.nodes.length,2);
  assert.equal(manual.settings['mixed-port'],7891);
  const script = copies["name-filter"],
    template = copies["script-layout"];
  const preview = await f.request(
    `/recipes/${script.id}/versions/1/preview`,
    "alice",
    "POST",
    { inputs, params: { keyword: "Tokyo" } },
  );
  assert.equal(preview.status, 200, await preview.clone().text());
  assert.equal((await preview.json()).nodes.length, 1);
  const single = {
    name: "One plan",
    target: "clash-meta",
    inputs,
    script: { recipe_id: script.id, version: 1, params: { keyword: "Tokyo" } },
  };
  const combined = await f.request("/subscriptions", "alice", "POST", {
    ...single, template: { recipe_id: template.id, version: 1 },
  });
  assert.equal(combined.status, 400);
  const subscription = await f.request("/subscriptions", "alice", "POST", single);
  assert.equal(subscription.status, 201, await subscription.clone().text());
  const saved = await subscription.json();
  const link = await (
    await f.request(`/subscriptions/${saved.id}/link`, "alice")
  ).json();
  const output = await f.dispatch(link.url, { method: "GET", headers: {} });
  assert.equal(output.status, 200);
  const yaml = await output.text();
  assert(yaml.includes("Tokyo"));
  assert(!yaml.includes("Paris"));
  assert(yaml.includes("Selected"));
  const empty = await f.request(
    `/recipes/${script.id}/versions/1/preview`,
    "alice",
    "POST",
    { inputs, params: { keyword: "Missing" } },
  );
  assert.equal(empty.status, 400);
  const spec = await (await f.request("/openapi.json", "alice")).json();
  assert(
    spec.paths["/api/v1/builtin-recipes/{slug}/copies"].post.responses["201"],
  );
  assert(
    !spec.paths["/api/v1/builtin-recipes/{slug}/copies"].post.parameters.some(
      (p: any) => p.name === "If-Match",
    ),
  );
});

test("built-in copies use current membership and reject a revoked key", async (t) => {
  const f = await circleFixture(t);
  const key = await f.createKey("alice");
  assert.equal((await f.request("/builtin-recipes", key.token)).status, 200);
  const path = "/builtin-recipes/select-all/copies",
    input = { name: "Key copy", version: 1 };
  const r = await f.request(path, key.token, "POST", input);
  assert.equal(r.status, 201, await r.clone().text());
  const copy = await r.json();
  assert.equal(
    (await f.request(`/recipes/${copy.id}/versions/1`, key.token)).status,
    200,
  );
  await f.request("/api-keys/" + key.key.id + "/revoke", "alice", "POST", {});
  assert.equal((await f.request(path, key.token, "POST", input)).status, 401);
});

test("official catalog publishes the same planner as default subscriptions", async () => {
  const { officialScriptSource } = await import("../../../tools/official-routing.mts");
  const { builtinRecipes } = await import("../src/catalog/recipes.ts");
  const { officialRouting } = await import("@palsproxy/contracts");
  const item = builtinRecipes.items.find(r => r.slug === officialRouting.slug && r.version === officialRouting.version);
  assert.equal(item?.bundle.payload.source, await officialScriptSource(), "Run node tools/official-routing.mts");
});
