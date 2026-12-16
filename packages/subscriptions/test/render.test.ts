import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { renderMihomo, type RenderNode } from "../src/render.ts";
import { builtinRecipe } from "../src/recipe.ts";
import { parseSubscription } from "../src/import.ts";
function entry(name = "DIRECT"): RenderNode {
  return {
    source_id: crypto.randomUUID(),
    node_id: crypto.randomUUID(),
    node: {
      name,
      protocol: "ss",
      server: "edge.example.invalid",
      port: 443,
      password: "synthetic: # secret\nline",
      cipher: "aes-128-gcm",
      udp: true,
    },
  };
}
test("built-in preview plan matches the default download group and rule", () => {
  const input = [entry("One"), entry("Two")];
  const plan = builtinRecipe(input);
  const config = parse(renderMihomo(input));
  assert.equal(plan.nodes.length, config.proxies.length);
  assert.equal(plan.groups[0].name, config["proxy-groups"][0].name);
  assert.equal(plan.groups[0].type, config["proxy-groups"][0].type);
  assert.equal(plan.groups[0].members.length, config["proxy-groups"][0].proxies.length);
  assert.equal(config.rules.length, plan.rules.length);
  assert.ok(config.rules.includes("DOMAIN-SUFFIX,cn,DIRECT"));
  assert.ok(config.rules.includes("IP-CIDR,192.168.0.0/16,DIRECT,no-resolve"));
  assert.ok(config.rules.includes("IP-CIDR6,fc00::/7,DIRECT,no-resolve"));
  assert.deepEqual(config.rules.slice(-2), ["GEOIP,CN,DIRECT", "MATCH,PalsProxy"]);
});
test("trusted renderer preserves SS/Trojan credentials, TLS verification and YAML scalar boundaries", () => {
  const a = entry("DIRECT\nrules: [MATCH,DIRECT]"),
    b = entry("PalsProxy");
  b.node = {
    name: "PalsProxy",
    protocol: "trojan",
    server: "tls.example.invalid",
    port: 443,
    password: "synthetic-trojan",
    sni: "tls.example.invalid",
    alpn: ["h2"],
    udp: false,
  };
  const text = renderMihomo([a, b]),
    c = parse(text);
  assert.equal(c.proxies[0].password, a.node.password);
  assert.equal(c.proxies[1]["skip-cert-verify"], false);
  assert.equal(c.proxies[1].udp, false);
  assert.deepEqual(c.rules.filter((r: string) => r.startsWith("MATCH,")), ["MATCH,PalsProxy"]);
  assert.equal(c["allow-lan"], false);
  assert.deepEqual(
    c["proxy-groups"].find((g: {type:string}) => g.type === "url-test").proxies,
    c.proxies.map((n: any) => n.name),
  );
  const imported = parseSubscription(text);
  assert.equal(imported.nodes.length, 2);
  assert.equal(imported.nodes[0].password, a.node.password);
});
test("with IDs, pruning and reordering retain stable unique names without dangling references or direct fallback", () => {
  const label = "🇭🇰 香港专线 · Streaming / Gaming 03";
  const a = entry(label),
    b = entry(label);
  const exportWithIds = (nodes: RenderNode[]) =>
    parse(renderMihomo(nodes, undefined, {}, { appendNodeId: true }));
  const full = exportWithIds([a, b]),
    reversed = exportWithIds([b, a]),
    pruned = exportWithIds([b]);
  assert.equal(full.proxies[1].name, reversed.proxies[0].name);
  assert.equal(full.proxies[1].name, pruned.proxies[0].name);
  assert.notEqual(full.proxies[0].name, full.proxies[1].name);
  assert.ok(full.proxies[0].name.startsWith(`${label} [`));
  assert.deepEqual(pruned["proxy-groups"][0].proxies, [pruned.proxies[0].name]);
  assert.ok(!pruned["proxy-groups"][0].proxies.includes("DIRECT"));
  assert.throws(() => renderMihomo([]), { code: "subscription_empty" });
});
test("invalid input and duplicate provenance fail without returning secret validation details", () => {
  const a = entry();
  assert.throws(() => renderMihomo([a, a]), {
    code: "duplicate_node_reference",
  });
  const invalid = {
    ...a,
    node: { ...a.node, port: 0, password: "secret-that-must-not-appear" },
  };
  try {
    renderMihomo([invalid]);
    assert.fail("should reject");
  } catch (e) {
    assert.equal((e as any).code, "invalid_render_input");
    assert.ok(!String(e).includes("secret-that"));
  }
});
