import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { recipeContext, recipeNodeRef, prepareRecipe } from "../src/recipe.ts";
import { renderMihomo, type RenderNode } from "../src/render.ts";
const node = (name: string): RenderNode => ({
  source_id: crypto.randomUUID(),
  node_id: crypto.randomUUID(),
  node: {
    name,
    protocol: "ss",
    server: "private.example.invalid",
    port: 443,
    password: "synthetic-secret",
    cipher: "aes-128-gcm",
    udp: true,
  },
});
function plan(nodes: RenderNode[]) {
  return {
    sdk_version: "1",
    target: "clash-meta",
    nodes: nodes.map((n) => ({ ref: recipeNodeRef(n) })),
    groups: [
      {
        id: "main",
        name: "DIRECT",
        type: "select",
        members: nodes.map((n) => ({ kind: "node", ref: recipeNodeRef(n) })),
      },
    ],
    rules: [
      {
        type: "DOMAIN-SUFFIX",
        value: "example.com",
        policy: { kind: "builtin", name: "REJECT" },
      },
      { type: "MATCH", policy: { kind: "group", id: "main" } },
    ],
  };
}
test("recipe context excludes connection secrets and renderer preserves authorized identity after rename/reorder", () => {
  const a = node("one"),
    b = node("two"),
    ctx = recipeContext([a, b]);
  assert.deepEqual(Object.keys(ctx.nodes[0]).sort(), [
    "name",
    "protocol",
    "ref",
  ]);
  assert(!JSON.stringify(ctx).includes(a.node.password));
  assert(!JSON.stringify(ctx).includes(a.node.server));
  const draft = plan([b, a]);
  Object.assign(draft.nodes[0], { name: "custom,REJECT" });
  const output = parse(renderMihomo([a, b], draft));
  assert.equal(output.proxies[0].password, b.node.password);
  assert(!output.proxies[0].name.includes(","));
  assert.deepEqual(
    output["proxy-groups"][0].proxies,
    output.proxies.map((p: { name: string }) => p.name),
  );
  assert.deepEqual(output.rules, [
    "DOMAIN-SUFFIX,example.com,REJECT",
    "MATCH,G-main DIRECT",
  ]);
  assert.equal(b.node.name, "two");
});
test("recipes reject revoked nodes, injected connection data, unknown groups, cycles and ambiguous fallbacks", () => {
  const a = node("one"),
    b = node("two");
  assert.throws(() => renderMihomo([a], plan([a, b])), {
    code: "unknown_node_reference",
  });
  const injected = plan([a]);
  Object.assign(injected.nodes[0], { password: "other" });
  assert.throws(() => prepareRecipe([a], injected), {
    code: "invalid_recipe_plan",
  });
  const raw = plan([a]);
  Object.assign(raw, { providers: { url: "https://example.invalid" } });
  assert.throws(() => prepareRecipe([a], raw), { code: "invalid_recipe_plan" });
  const missing = plan([a]);
  missing.rules[1].policy.id = "missing";
  assert.throws(() => prepareRecipe([a], missing), {
    code: "unknown_group_reference",
  });
  const cycle = plan([a]);
  Object.assign(cycle.groups[0], { members: [{ kind: "group", id: "main" }] });
  assert.throws(() => prepareRecipe([a], cycle), {
    code: "cyclic_group_reference",
  });
  const rules = plan([a]);
  rules.rules.reverse();
  assert.throws(() => prepareRecipe([a], rules), {
    code: "invalid_rule_order",
  });
  const empty = plan([a]);
  empty.groups[0].members = [];
  assert.throws(() => prepareRecipe([a], empty), {
    code: "invalid_recipe_plan",
  });
  const dup = plan([a, a]);
  assert.throws(() => prepareRecipe([a], dup), {
    code: "duplicate_node_reference",
  });
  const injectRule = plan([a]);
  injectRule.rules[0].value = "example.com,DIRECT";
  assert.throws(() => prepareRecipe([a], injectRule), {
    code: "invalid_recipe_plan",
  });
});
