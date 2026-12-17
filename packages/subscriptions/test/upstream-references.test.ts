import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { importUpstreamMetadata } from "../src/import-groups.ts";
import { compileTemplate } from "../src/template.ts";
import { renderSubscription } from "../src/output.ts";
import { UpstreamIndex } from "../src/upstream.ts";
import { parseSubscription } from "../src/import.ts";
import {
  formatSubscriptionYaml,
  parseSubscriptionYaml,
} from "../src/subscription-yaml.ts";
import { recipeTemplateSchema } from "@palsproxy/contracts";

const source_id = crypto.randomUUID();
const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
function data(order: string[], name = "Fast", type = "url-test") {
  const nodes = ids.map((id, i) => ({
    id,
    name: ["JP One", "JP Two", "US Three"][i],
    protocol: "http" as const,
  }));
  const { upstreamPolicies, upstreamGroups } = importUpstreamMetadata(
    [
      ...Array.from({ length: 16 }, (_, i) => ({
        name: "Group " + i,
        type: "select",
        proxies: ["JP One"],
      })),
      {
        name,
        type,
        proxies: order,
        interval: 300,
        ...(type === "load-balance" && { strategy: "round-robin" }),
        tolerance: 35,
        lazy: false,
        url: "https://example.invalid/ignore",
      },
      {
        name: "Choice",
        type: "select",
        proxies: ["DIRECT", name, "JP One", "REJECT"],
      },
    ],
    [],
    nodes,
    false,
  );
  const upstream = new UpstreamIndex({
    nodes,
    upstream_policies: upstreamPolicies,
  });
  return nodes.map(({ id, name, protocol }, i) => ({
    source_id,
    source_alias: "demo",
    node_id: id,
    upstream,
    upstream_groups: upstreamGroups?.get(name),
    node: {
      protocol,
      name,
      server: "test.example.invalid",
      port: 8080 + i,
      tls: false,
      username: "",
      password: "",
      udp: false as const,
    },
  }));
}
const keep = {
  kind: "nodes",
  source_alias: "demo",
  upstream_group: "Choice",
  preserve_group: true,
} as const;
const filter = {
  kind: "nodes",
  source_id,
  upstream_group: "Fast",
  protocol: "http",
  name_contains: "one",
  region: "JP",
} as const;
const template = (members: unknown[]) => ({
  schema_version: 1,
  groups: [{ id: "daily", name: "Daily", type: "select", members }],
  rules: [{ type: "MATCH", policy: { kind: "group", id: "daily" } }],
});

test("upstream choices follow snapshot order, preserve nested actions and reuse children without carrying a probe URL", () => {
  const nodes = data(["JP Two", "JP One"]);
  const { plan } = compileTemplate(
    nodes,
    template([keep, { ...keep, upstream_group: "Fast" }]),
  );
  assert.equal(plan.groups.length, 3);
  const fast = plan.groups.find((g) => g.name === "Fast")!;
  assert.deepEqual(
    fast.members.map((m) => m.kind === "node" && m.ref),
    [ids[1], ids[0]].map((i) => source_id + ":" + i),
  );
  const group = plan.groups.find((g) => g.name === "Choice")!;
  assert.deepEqual(group.members, [
    { kind: "builtin", name: "DIRECT" },
    { kind: "group", id: fast.id },
    { kind: "node", ref: source_id + ":" + ids[0] },
    { kind: "builtin", name: "REJECT" },
  ]);
  const yaml = parse(renderSubscription("clash-meta", nodes, plan));
  const choice = yaml["proxy-groups"].find(
    (g: { type: string }) => g.type === "url-test",
  );
  assert.equal(choice.interval, 300);
  assert.equal(choice.tolerance, 35);
  assert.equal(choice.lazy, false);
  assert.doesNotMatch(choice.url, /example.invalid/);
  assert.match(
    renderSubscription("surge", nodes, plan),
    /interval=300, tolerance=35/,
  );
  assert.match(renderSubscription("sing-box", nodes, plan), /300s/);
  const refreshed = compileTemplate(
    data(["US Three", "JP Two"]),
    template([keep]),
  ).plan;
  assert.equal(refreshed.nodes.length, 3);
  assert.throws(
    () =>
      compileTemplate(
        nodes.filter((n) => n.node_id === ids[2]),
        template([keep]),
      ),
    { code: "template_input_unavailable" },
  );
  assert.throws(
    () =>
      compileTemplate(
        data(["JP One"], "Renamed"),
        template([{ ...keep, upstream_group: "Fast" }]),
      ),
    { code: "template_input_unavailable" },
  );
  const fallback = data(["JP Two"], "Fast", "fallback");
  const failover = compileTemplate(fallback, template([keep])).plan;
  assert.equal(
    failover.groups.find((g) => g.name === "Fast")?.type,
    "fallback",
  );
  assert.match(renderSubscription("surge", fallback, failover), / = fallback,/);
});

test("flattened membership intersects all filters even beyond 16 labels and round-trips with preserved groups", () => {
  const nodes = data(["JP One", "JP Two", "US Three"]);
  assert.equal(nodes[0].upstream_groups?.length, 16);
  assert.deepEqual(compileTemplate(nodes, template([filter])).plan.nodes, [
    { ref: source_id + ":" + ids[0] },
  ]);
  assert.throws(() => compileTemplate(nodes.slice(1), template([filter])), {
    code: "template_input_unavailable",
  });
  for (const invalid of [
    { ...keep, region: "US" },
    { ...keep, source_alias: undefined },
    { ...keep, upstream_group: undefined },
  ])
    assert.ok(!recipeTemplateSchema.safeParse(template([invalid])).success);
  const { groups, rules } = recipeTemplateSchema.parse(
    template([filter, keep]),
  );
  const draft = {
    inputs: [
      {
        source_id,
        source_alias: "demo",
        required: true,
        selector: { mode: "all" as const },
      },
    ],
    plan: { groups, rules },
  };
  assert.deepEqual(parseSubscriptionYaml(formatSubscriptionYaml(draft), true), {
    draft,
  });
});
test("a 500-node Clash source with a full group is usable without exposing connection data", () => {
  const proxies = Array.from({ length: 500 }, (_, i) => ({
    name: "JP " + i,
    type: "http",
    server: "test.invalid",
    port: i + 80,
  }));
  const imported = parseSubscription(
    JSON.stringify({
      proxies,
      "proxy-groups": [
        { name: "All", type: "select", proxies: proxies.map((n) => n.name) },
      ],
    }),
  );
  assert.equal(imported.upstreamPolicies?.[0].members.length, 500);
  assert.doesNotMatch(
    JSON.stringify(imported.upstreamPolicies),
    /test.invalid/,
  );
});

test("nested load balancing survives refresh, with explicit client constraints", () => {
  const nodes = data(["JP One", "JP Two"], "Fast", "load-balance");
  const { plan } = compileTemplate(nodes, template([keep]));
  const fast = plan.groups.find((g) => g.name === "Fast")!;
  assert.equal(fast.strategy, "round-robin");
  assert.ok(nodes[0].upstream.groups.get("Choice")?.mihomoStrategy);
  assert.match(
    renderSubscription("clash-meta", nodes, plan),
    /strategy: round-robin/,
  );
  assert.throws(() => renderSubscription("sing-box", nodes, plan), {
    code: "sing_box_unsupported_load_balance",
  });
  assert.throws(() => renderSubscription("surge", nodes, plan), {
    code: "surge_unsupported_strategy",
  });
  fast.strategy = "consistent-hashing";
  assert.match(
    renderSubscription("surge", nodes, plan),
    /load-balance, .*interval=300, persistent=true/,
  );
});

test("URL test settings round trip through YAML, templates and client profiles", () => {
  const nodes = data(["JP One", "JP Two"]);
  const raw = template([filter]);
  const url = "https://cp.cloudflare.com/generate_204";
  const group = {
    ...raw.groups[0],
    type: "url-test",
    interval: 120,
    tolerance: 0,
    url,
    lazy: false,
    timeout: 3500,
  };
  const { groups, rules } = recipeTemplateSchema.parse({
    ...raw,
    groups: [group],
  });
  const draft = {
    inputs: [
      {
        source_id,
        source_alias: "demo",
        required: true,
        selector: { mode: "all" as const },
      },
    ],
    plan: { groups, rules },
  };
  assert.deepEqual(parseSubscriptionYaml(formatSubscriptionYaml(draft), true), {
    draft,
  });
  for (const extra of [
    { url: "https://test.invalid/private" },
    { interval: 0 },
    { tolerance: -1 },
    { strategy: "sticky-sessions" },
    { type: "select" },
  ])
    assert.ok(
      !recipeTemplateSchema.safeParse({
        ...raw,
        groups: [{ ...group, ...extra }],
      }).success,
    );
  const { plan } = compileTemplate(nodes, { ...raw, groups });
  const mihomo = parse(renderSubscription("clash-meta", nodes, plan))[
    "proxy-groups"
  ][0];
  assert.deepEqual(
    [
      mihomo.timeout,
      mihomo.lazy,
      mihomo.interval,
      mihomo.url,
      mihomo.tolerance,
    ],
    [3500, false, 120, url, 0],
  );
  const surge = renderSubscription("surge", nodes, plan);
  assert.ok(surge.includes("proxy-test-url = " + url));
  assert.match(surge, /interval=120, tolerance=0/);
  const box = JSON.parse(
    renderSubscription("sing-box", nodes, plan),
  ).outbounds.find((g: { type: string }) => g.type === "urltest");
  assert.deepEqual([box.url, box.interval, box.tolerance], [url, "120s", 0]);
});
