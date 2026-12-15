import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceProtocolNames } from "@palsproxy/contracts";
const cli = fileURLToPath(new URL("../tools/template-check.ts", import.meta.url));
const template = fileURLToPath(new URL("../examples/template.json", import.meta.url));
const fixture = fileURLToPath(new URL("../examples/context.json", import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    timeout: 5000,
  });
test("local template planning accepts every supported protocol without inventing connection data", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-template-protocols-"));
  try {
    const path = join(dir, "context.json"),
      source = crypto.randomUUID();
    const nodes = sourceProtocolNames.map((protocol) => ({
      ref: source + ":" + crypto.randomUUID(),
      name: protocol,
      blocked_hostnames: ["blocked.example"],
      protocol,
    }));
    await writeFile(
      path,
      JSON.stringify({ sdkVersion: "1", target: "clash-meta", nodes }),
    );
    const result = run(template, path);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).plan.rules[0], {
      type: "DOMAIN", value: "blocked.example", policy: { kind: "builtin", name: "REJECT" },
    });
    assert.deepEqual(
      JSON.parse(result.stdout).plan.nodes.map((n: { ref: string }) => n.ref),
      nodes.map((n) => n.ref),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("local template CLI compiles safe JSON context without credentials or network", () => {
  const result = run(template, fixture);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.state, "local-preview");
  assert.equal(output.distribution_checked, false);
  assert.equal(output.plan.nodes.length, 1);
  assert.equal(output.settings["mixed-port"], 7891);
  assert(!result.stdout.includes("synthetic-local-only"));
  assert(!result.stdout.includes("server"));
});
test("local CLI rejects secrets, code, oversized files and duplicate identities without echoing input", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-template-cli-"));
  try {
    const context = JSON.parse(await readFile(fixture, "utf8"));
    for (const [value, expected] of [
      [{ ...context, password: "DO-NOT-ECHO" }, "invalid_local_context"],
      [
        { ...context, nodes: [...context.nodes, ...context.nodes] },
        "duplicate_node_reference",
      ],
    ] as const) {
      const path = join(dir, "context.json");
      await writeFile(path, JSON.stringify(value));
      const result = run(template, path);
      assert.equal(result.status, 1);
      assert.equal(JSON.parse(result.stderr).error, expected);
      assert(!result.stderr.includes("DO-NOT-ECHO"));
      assert.equal(result.stdout, "");
    }
    for (const data of ['throw new Error("DO-NOT-ECHO")', " ".repeat(65537)]) {
      const path = join(dir, "template.json");
      await writeFile(path, data);
      const result = run(path, fixture);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert(!result.stderr.includes("DO-NOT-ECHO"));
    }
    assert.equal(run().status, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local template parameters use the shared validator and typed setting bindings", async () => {
  const dir = await mkdtemp(join(tmpdir(), "palsproxy-template-params-"));
  try {
    const rawTemplate = JSON.parse(await readFile(template, "utf8"));
    rawTemplate.parameter_bindings = {
      "mixed-port": "port",
      "allow-lan": "lan",
    };
    const rawContext = {
      ...JSON.parse(await readFile(fixture, "utf8")),
      parameterDefinitions: {
        port: {
          type: "number",
          label: "Port",
          integer: true,
          minimum: 1,
          maximum: 65535,
          default: 7897,
        },
        lan: { type: "boolean", label: "LAN", default: false },
      },
      params: { lan: true },
    };
    const templatePath = join(dir, "template.json"),
      contextPath = join(dir, "context.json");
    await writeFile(templatePath, JSON.stringify(rawTemplate));
    await writeFile(contextPath, JSON.stringify(rawContext));
    const result = run(templatePath, contextPath);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).settings, {
      ...rawTemplate.base,
      "mixed-port": 7897,
      "allow-lan": true,
    });
    await writeFile(
      contextPath,
      JSON.stringify({ ...rawContext, params: { port: "7897", lan: true } }),
    );
    const wrong = run(templatePath, contextPath);
    assert.equal(wrong.status, 1);
    assert.equal(JSON.parse(wrong.stderr).error, "invalid_recipe_parameters");
    rawTemplate.parameter_bindings["mixed-port"] = "missing";
    await writeFile(templatePath, JSON.stringify(rawTemplate));
    await writeFile(contextPath, JSON.stringify(rawContext));
    assert.equal(
      JSON.parse(run(templatePath, contextPath).stderr).error,
      "template_parameter_unavailable",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
