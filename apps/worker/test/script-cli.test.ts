import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sourceProtocolNames } from "@palsproxy/contracts";
const root = new URL("../../../", import.meta.url);
const run = (script: string, context: string) =>
  spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("apps/worker/tools/script-check.ts", root)),
      script,
      context,
    ],
    { encoding: "utf8", timeout: 15000, maxBuffer: 1048576 },
  );
test("local scripts receive every supported protocol as credential-free metadata", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-script-protocols-"));
  try {
    const source = crypto.randomUUID(),
      script = join(dir, "recipe.js"),
      context = join(dir, "context.json");
    const nodes = sourceProtocolNames.map((protocol) => ({
      ref: source + ":" + crypto.randomUUID(),
      name: "Node",
      protocol,
      source_alias: "daily",
      upstream_routes: [{ hostname: "ai.example", purpose: "ai" }],
      source_purposes: [{ name: "Infra", hostname: "office.example" }],
      blocked_hostnames: ["blocked.example"],
    }));
    await writeFile(
      context,
      JSON.stringify({ sdkVersion: "1", target: "clash-meta", nodes }),
    );
    await writeFile(
      script,
      "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref,name:n.protocol+':'+n.source_alias+':'+n.upstream_routes[0].purpose+':'+n.source_purposes[0].name})),groups:[{id:'all',name:'All',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'all'}}]})",
    );
    const result = run(script, context);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).plan.rules[0], {
      type: "DOMAIN", value: "blocked.example", policy: { kind: "builtin", name: "REJECT" },
    });
    assert.deepEqual(
      JSON.parse(result.stdout).plan.nodes.map((n: { name: string }) => n.name),
      sourceProtocolNames.map((p) => p + ":daily:ai:Infra"),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("local script command runs async code in the shared sandbox and returns safe previews", () => {
  const result = run(
    fileURLToPath(new URL("packages/subscriptions/examples/recipe.js", root)),
    fileURLToPath(new URL("packages/subscriptions/examples/context.json", root)),
  );
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.state, "local-preview");
  assert.equal(data.plan.nodes.length, 1);
  assert.equal(data.distribution_checked, false);
  assert(!result.stdout.includes("synthetic-local-only"));
  assert(!result.stdout.includes("example.invalid"));
});
test("local script command bounds execution and rejects credentials without echoing input", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-script-cli-"));
  try {
    const fixture = await readFile(
      new URL("packages/subscriptions/examples/context.json", root),
      "utf8",
    );
    const context = join(dir, "context.json"),
      script = join(dir, "recipe.js");
    await writeFile(context, fixture);
    for (const [source, code] of [
      ["export default ()=>{while(true){}}", "script_budget_exceeded"],
      ["export default ()=>{throw Error('DO-NOT-ECHO')}", "script_failed"],
      ["export default ()=>new Promise(()=>{})", "script_unsettled"],
      ["export default ()=>process.env", "script_failed"],
    ]) {
      await writeFile(script, source);
      const result = run(script, context);
      assert.equal(result.status, 1);
      assert.equal(JSON.parse(result.stderr).error, code);
      assert.equal(result.stdout, "");
      assert(!result.stderr.includes("DO-NOT-ECHO"));
    }
    await writeFile(
      context,
      JSON.stringify({ ...JSON.parse(fixture), password: "DO-NOT-ECHO" }),
    );
    const rejected = run(script, context);
    assert.equal(rejected.status, 1);
    assert.equal(JSON.parse(rejected.stderr).error, "invalid_local_context");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local script transport preserves multilingual context and results across stream chunks", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-script-unicode-"));
  try {
    const name = "多语言".repeat(15);
    const nodes = Array.from({ length: 400 }, (_, index) => ({
      ref:
        "10000000-0000-4000-8000-000000000001:20000000-0000-4000-8000-" +
        String(index + 1).padStart(12, "0"),
      name,
      protocol: "ss",
    }));
    const context = join(dir, "context.json"),
      script = join(dir, "recipe.js");
    await writeFile(
      context,
      JSON.stringify({ sdkVersion: "1", target: "clash-meta", nodes }),
    );
    await writeFile(
      script,
      "export default ctx=>({sdk_version:'1',target:'clash-meta',nodes:ctx.nodes.map(n=>({ref:n.ref,name:n.name})),groups:[{id:'main',name:'Main',type:'select',members:ctx.nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]})",
    );
    const result = run(script, context);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.plan.nodes.length, 400);
    assert(
      output.plan.nodes.every((node: { name: string }) => node.name === name),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local scripts receive validated parameter defaults and reject undeclared or mistyped values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-script-params-"));
  try {
    const fixture = JSON.parse(
      await readFile(
        new URL("packages/subscriptions/examples/context.json", root),
        "utf8",
      ),
    );
    const context = join(dir, "context.json"),
      script = join(dir, "recipe.js");
    const parameterDefinitions = {
      prefix: {
        type: "string",
        label: "Prefix",
        enum: ["JP", "US"],
        default: "JP",
      },
      count: {
        type: "number",
        label: "Count",
        integer: true,
        minimum: 1,
        maximum: 2,
        required: true,
      },
      enabled: { type: "boolean", label: "Enabled", default: false },
    };
    await writeFile(
      script,
      "export default ctx=>{if(ctx.params.enabled!==false||'parameterDefinitions' in ctx)throw Error('invalid context');const nodes=ctx.nodes.slice(0,ctx.params.count);return {sdk_version:'1',target:'clash-meta',nodes:nodes.map(n=>({ref:n.ref,name:ctx.params.prefix})),groups:[{id:'main',name:'Main',type:'select',members:nodes.map(n=>({kind:'node',ref:n.ref}))}],rules:[{type:'MATCH',policy:{kind:'group',id:'main'}}]}}",
    );
    await writeFile(
      context,
      JSON.stringify({
        ...fixture,
        parameterDefinitions,
        params: { count: 1 },
      }),
    );
    const result = run(script, context);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).plan.nodes[0].name, "JP");
    for (const params of [
      { count: "1" },
      { count: 1, secret: "DO-NOT-ECHO" },
      { count: 0 },
      { count: 1, prefix: "XX" },
    ]) {
      await writeFile(
        context,
        JSON.stringify({ ...fixture, parameterDefinitions, params }),
      );
      const rejected = run(script, context);
      assert.equal(rejected.status, 1);
      assert.equal(
        JSON.parse(rejected.stderr).error,
        "invalid_recipe_parameters",
      );
      assert(!rejected.stderr.includes("DO-NOT-ECHO"));
      assert.equal(rejected.stdout, "");
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
