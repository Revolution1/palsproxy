import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { compileTemplate, renderTemplateMihomo } from "../src/template.ts";
import { renderMihomo, type RenderNode } from "../src/render.ts";
const node = (name: string): RenderNode => ({
  source_id: crypto.randomUUID(),
  node_id: crypto.randomUUID(),
  node: {
    name,
    protocol: "ss",
    server: "example.invalid",
    port: 443,
    password: "synthetic-private",
    cipher: "aes-128-gcm",
    udp: true,
  },
});
const template = {
  schema_version: 1,
  base: { "mixed-port": 7891, "allow-lan": false, "log-level": "error" },
  groups: [
    {
      id: "daily",
      name: "Daily",
      type: "select",
      members: [{ kind: "nodes" }],
    },
  ],
  rules: [
    {
      type: "DOMAIN-SUFFIX",
      value: "example.com",
      policy: { kind: "builtin", name: "REJECT" },
    },
    { type: "MATCH", policy: { kind: "group", id: "daily" } },
  ],
};
test("structured templates render current authorized nodes with explicit settings and stable group references", () => {
  const a = node("one"),
    b = node("two");
  const full = parse(renderTemplateMihomo([a, b], template));
  assert.equal(full["mixed-port"], 7891);
  assert.equal(full["log-level"], "error");
  assert.equal(full["allow-lan"], false);
  assert.equal(full.mode, "rule");
  assert.equal(full.proxies.length, 2);
  assert.equal(full.proxies[0].password, a.node.password);
  assert.deepEqual(full.rules, [
    "DOMAIN-SUFFIX,example.com,REJECT",
    "MATCH,G-daily Daily",
  ]);
  const pruned = parse(renderTemplateMihomo([b], template));
  assert.equal(pruned.proxies.length, 1);
  assert.equal(pruned.proxies[0].name, full.proxies[1].name);
  assert.deepEqual(pruned["proxy-groups"][0].proxies, [pruned.proxies[0].name]);
});
test("template source bindings fail closed when removed and cannot smuggle endpoints/providers/settings", () => {
  const a = node("one"),
    b = node("two");
  const scoped = {
    ...template,
    groups: [
      {
        ...template.groups[0],
        members: [{ kind: "nodes", source_id: a.source_id }],
      },
    ],
  };
  const output = parse(renderTemplateMihomo([a, b], scoped));
  assert.equal(output.proxies.length, 1);
  assert.equal(output.proxies[0].password, a.node.password);
  assert.throws(() => compileTemplate([b], scoped), {
    code: "template_input_unavailable",
  });
  assert.throws(
    () =>
      compileTemplate([a], {
        ...template,
        proxies: [{ server: "arbitrary.invalid" }],
      }),
    { code: "invalid_recipe_template" },
  );
  assert.throws(
    () =>
      compileTemplate([a], {
        ...template,
        base: { "external-controller": "0.0.0.0:9090" },
      }),
    { code: "invalid_recipe_template" },
  );
  assert.throws(() => renderMihomo([a], undefined, { proxies: [] }), {
    code: "invalid_recipe_settings",
  });
  assert.throws(
    () =>
      compileTemplate([a], {
        ...template,
        groups: [
          { ...template.groups[0], members: [{ kind: "group", id: "daily" }] },
        ],
      }),
    { code: "invalid_recipe_plan" },
  );
  const cyclic = {
    ...template,
    groups: [
      {
        ...template.groups[0],
        members: [{ kind: "nodes" }, { kind: "group", id: "daily" }],
      },
    ],
  };
  assert.throws(() => compileTemplate([a], cyclic), {
    code: "cyclic_group_reference",
  });
  const duplicate = {
    ...template,
    groups: [
      {
        ...template.groups[0],
        members: [{ kind: "nodes" }, { kind: "nodes" }],
      },
    ],
  };
  assert.equal(
    compileTemplate([a], duplicate).plan.groups[0].members.length,
    1,
  );
  assert.throws(() => compileTemplate([], template), {
    code: "invalid_recipe_plan",
  });
});

test("draft slots preserve script selection, names, groups and rules while rechecking current inputs", () => {
  const a = node("one"),
    b = node("two");
  const ref = a.source_id + ":" + a.node_id;
  const draft = {
    sdk_version: "1",
    target: "clash-meta",
    nodes: [{ ref, name: "Script choice" }],
    groups: [
      {
        id: "script",
        name: "Script group",
        type: "select",
        members: [{ kind: "node", ref }],
      },
    ],
    rules: [{ type: "MATCH", policy: { kind: "group", id: "script" } }],
  };
  const raw = {
    schema_version: 2,
    base: { "mixed-port": 7892 },
    bindings: {
      nodes: "script.nodes",
      groups: "script.groups",
      rules: "script.rules",
    },
  };
  const compiled = compileTemplate([a, b], raw, draft);
  assert.deepEqual(compiled.plan, draft);
  const output = parse(renderMihomo([a, b], compiled.plan, compiled.settings));
  assert.equal(output.proxies.length, 1);
  assert.ok(output.proxies[0].name.includes("Script choice"));
  assert.equal(output["mixed-port"], 7892);
  assert.throws(() => compileTemplate([b], raw, draft), {
    code: "unknown_node_reference",
  });
  assert.throws(() => compileTemplate([a, b], raw), {
    code: "template_input_unavailable",
  });
  assert.throws(
    () =>
      compileTemplate(
        [a, b],
        { ...raw, bindings: { ...raw.bindings, nodes: "raw.nodes" } },
        draft,
      ),
    { code: "invalid_recipe_template" },
  );
  assert.equal(a.node.name, "one");
});

test("source aliases bind only supplied authorized candidates and reject missing aliases", () => {
 const a={...node('one'),source_alias:'daily'},b={...node('two'),source_alias:'travel'};
 const value={...template,groups:[{...template.groups[0],members:[{kind:'nodes',source_alias:'daily'}]}]};
 const result=compileTemplate([a,b],value);
 assert.equal(result.plan.nodes.length,1);
 assert.equal(result.plan.nodes[0].ref,a.source_id+':'+a.node_id);
 assert.throws(()=>compileTemplate([b],value),/template_input_unavailable/);
});
