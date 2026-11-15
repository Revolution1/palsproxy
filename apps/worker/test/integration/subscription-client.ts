import { runQuickJSRecipe } from "../../src/adapters/recipe-quickjs.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { circleFixture } from "../fixtures/circle.ts";
import { SubscriptionDownload } from "../../src/services/subscription-download.ts";

test("actual Mihomo accepts full and IP-pruned generated subscriptions", async (t) => {
  const executable = process.env.PALSPROXY_MIHOMO_BIN;
  assert.ok(
    executable,
    "Set PALSPROXY_MIHOMO_BIN to a verified official Mihomo executable",
  );
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-client-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const f = await circleFixture(t, {
    runtime: true,
    scriptExecution: true,
    origin: "http://127.0.0.1:8788",
    ipMode: "local",
  });
  const sources = [];
  for (const node of [
    {
      name: "SS: quoted # node",
      protocol: "ss",
      server: "edge.example.invalid",
      port: 443,
      cipher: "aes-128-gcm",
      password: "synthetic: # ss\npassword",
    },
    {
      name: "Trojan: quoted # node",
      protocol: "trojan",
      server: "tls.example.invalid",
      port: 443,
      sni: "tls.example.invalid",
      alpn: ["h2", "http/1.1"],
      password: "synthetic: # trojan\npassword",
    },
  ]) {
    const r = await f.request("/sources", "alice", "POST", {
      name: node.name,
      kind: "manual",
      nodes: [node],
    });
    assert.equal(r.status, 201);
    sources.push(await r.json());
  }
  const r = await f.request("/subscriptions", "alice", "POST", {
    name: "Client validation",
    target: "clash-meta",
    inputs: sources.map((s) => ({
      source_id: s.id,
      required: false,
      selector: { mode: "all" },
    })),
  });
  assert.equal(r.status, 201);
  const sub = await r.json(),
    link = await (
      await f.request("/subscriptions/" + sub.id + "/link", "alice")
    ).json();
  const full = await f.request(
    new URL(link.url).pathname.replace("/api/v1", ""),
    "unknown",
  );
  assert.equal(full.status, 200);
  const check = async (name: string, text: string) => {
    const path = join(dir, name + ".yaml");
    await writeFile(path, text, { mode: 0o600 });
    const result = spawnSync(executable, ["-t", "-d", dir, "-f", path], {
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(
      result.status,
      0,
      result.error?.message ?? result.stdout + result.stderr,
    );
  };
  await check("full", await full.text());
  const template = await readFile(
    new URL(
      "../../../../packages/subscriptions/examples/template.json",
      import.meta.url,
    ),
    "utf8",
  );
  const uploaded = await f.request("/recipes", "alice", "POST", {
    name: "Client template",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: { kind: "template", format: "json", source: template },
    },
  });
  assert.equal(uploaded.status, 201);
  const recipe = await uploaded.json();
  const bound = await f.request(
    "/subscriptions/" + sub.id,
    "alice",
    "PUT",
    {
      name: "Templated client",
      target: "clash-meta",
      inputs: sources.map((source) => ({
        source_id: source.id,
        required: false,
        selector: { mode: "all" },
      })),
      template: { recipe_id: recipe.id, version: 1 },
    },
    { "If-Match": '"1"' },
  );
  assert.equal(bound.status, 200);
  const templated = await f.request(
    new URL(link.url).pathname.replace("/api/v1", ""),
    "unknown",
  );
  assert.equal(templated.status, 200);
  await check("template-full", await templated.text());
  assert.equal(
    (
      await f.request(
        "/sources/" + sources[0].id + "/distribution",
        "alice",
        "PUT",
        { enabled: true, max_unique_ips: 1, window_seconds: 21600 },
        { "If-Match": '"1"' },
      )
    ).status,
    200,
  );
  const scriptUpload = await f.request("/recipes", "alice", "POST", {
    name: "Client script",
    bundle: {
      sdk_version: "1",
      target: "clash-meta",
      payload: {
        kind: "script",
        language: "javascript",
        source:
          "export default async ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref})),groups:[{id:'main',name:'Script',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
      },
    },
  });
  assert.equal(scriptUpload.status, 201);
  const scriptRecipe = await scriptUpload.json();
  const scriptBound = await f.request(
    "/subscriptions/" + sub.id,
    "alice",
    "PUT",
    {
      name: "Script client",
      target: "clash-meta",
      inputs: sources.map((source) => ({
        source_id: source.id,
        required: false,
        selector: { mode: "all" },
      })),
      template: { recipe_id: scriptRecipe.id, version: 1 },
    },
    { "If-Match": '"2"' },
  );
  assert.equal(scriptBound.status, 200);
  const scriptFull = await f.request(
    new URL(link.url).pathname.replace("/api/v1", ""),
    "unknown",
  );
  assert.equal(scriptFull.status, 200);
  await check("script-full", await scriptFull.text());
  f.env.RECIPE_RUNNER = runQuickJSRecipe;
  const pruned = await new SubscriptionDownload(f.env).generate(
    link.url.split("/").at(-1),
    "192.0.2.8",
  );
  assert.equal(pruned.node_count, 1);
  assert.ok(!pruned.text.includes("synthetic: # ss"));
  await check("pruned", pruned.text);
});
