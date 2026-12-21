import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import type { ClientGroups, SubscriptionTarget } from "@palsproxy/contracts";
import { addClientGroups, compileTemplate } from "../src/template.ts";
import { prepareRecipe } from "../src/recipe.ts";
import { renderSubscription, prepareRoutedRecipe } from "../src/output.ts";

const source_id = crypto.randomUUID();
const input = ["main", "backup", "office"].map((name, i) => ({
  source_id,
  node_id: crypto.randomUUID(),
  region: ["US", "JP", "GB"][i],
  node: {
    name,
    protocol: "ss" as const,
    server: "example.invalid",
    port: 443 + i,
    cipher: "aes-128-gcm" as const,
    password: "synthetic",
    udp: true,
  },
}));
const [a, b, c] = input.map((n) => ({
  kind: "node" as const,
  ref: source_id + ":" + n.node_id,
}));
const daily = { kind: "group" as const, id: "daily" };
const office = { kind: "group" as const, id: "work" };
const probe = "https://cp.cloudflare.com/generate_204";
const template = {
  schema_version: 1,
  groups: [
    {
      id: "daily",
      name: "Daily",
      type: "fallback",
      members: [b, a],
      url: probe,
    },
    { id: "work", name: "Office", type: "fallback", members: [c], url: probe },
  ],
  rules: [
    { type: "DOMAIN", value: "update.example.invalid", policy: daily },
    { type: "DOMAIN-SUFFIX", value: "office.example.invalid", policy: office },
    {
      type: "DOMAIN-SUFFIX",
      value: "lan",
      policy: { kind: "builtin", name: "DIRECT" },
    },
    { type: "MATCH", policy: daily },
  ],
};
function compile(
  options?: ClientGroups,
  target: SubscriptionTarget = "clash-meta",
  raw: unknown = template,
) {
  const { plan } = compileTemplate(input, raw);
  addClientGroups(plan, input, target, options);
  return prepareRecipe(input, plan).plan;
}

test("MATCH alone switches via the original fallback first, with a separate office policy", () => {
  const plan = compile();
  assert.deepEqual(plan.rules.slice(0, -1), template.rules.slice(0, -1));
  const conf = parse(renderSubscription("clash-meta", input, plan));
  assert.equal(conf.rules.at(-1), "MATCH,PalsProxy");
  const [root, main, work, auto] = conf["proxy-groups"];
  assert.equal(root.type, "select");
  assert.equal(main.type, "fallback");
  assert.equal(auto.type, "url-test");
  assert.deepEqual(root.proxies, [main.name, auto.name, "backup", "main"]);
  assert.deepEqual(auto.proxies, main.proxies);
  assert.deepEqual(work.proxies, ["office"]);
  assert.deepEqual(
    compile({ enabled: false }),
    compileTemplate(input, template).plan,
  );
  assert.deepEqual(compile({ url_test: false }).groups[0].members, [
    daily,
    b,
    a,
  ]);
  for (const target of ["surge", "surge-mac"] as const) {
    const conf = renderSubscription(target, input, compile({}, target));
    assert.ok(conf.includes("proxy-test-url = " + probe));
    assert.ok(conf.includes("FINAL,G-default PalsProxy"));
  }
});

test("manual outlets keep the first choice, reuse groups and respect target capabilities", () => {
  const raw = {
    ...template,
    groups: [
      { id: "daily", name: "Daily", type: "select", members: [a, b] },
      { id: "auto", name: "Other", type: "select", members: [c] },
    ],
    rules: [template.rules.at(-1)],
  };
  const plan = compile({ by_region: true }, "sing-box", raw);
  assert.deepEqual(plan.groups[0].members.slice(0, 2), [a, b]);
  assert.deepEqual(
    plan.groups.map((g) => g.id),
    ["daily", "auto", "auto-2", "region-JP", "region-US"],
  );
  const json = JSON.parse(renderSubscription("sing-box", input, plan));
  assert.equal(json.route.final, "G-daily Daily");
  assert.equal(
    plan.groups.some((g) => g.type === "fallback"),
    false,
  );
  const clash = compile({ url_test: false }, "clash-meta", raw);
  assert.deepEqual(clash.groups.at(-1)?.members, [a, b]);
  assert.equal(clash.groups.at(-1)?.type, "fallback");
  assert.deepEqual(
    compile({ url_test: false, fallback: false }, "clash-meta", raw),
    compileTemplate(input, raw).plan,
  );
});

test("a regional selector cannot become its own child", () => {
  const raw = {
    ...template,
    groups: [{ id: "daily", name: "US", type: "select", members: [a] }],
    rules: [template.rules.at(-1)],
  };
  assert.deepEqual(
    compile({ by_region: true }, "clash-meta", raw),
    compileTemplate(input, raw).plan,
  );
});

test("fixed, direct and rejected final rules and node lists never acquire a selector", () => {
  for (const policy of [
    a,
    { kind: "builtin", name: "DIRECT" },
    { kind: "builtin", name: "REJECT" },
  ]) {
    const raw = { ...template, rules: [{ type: "MATCH", policy }] };
    assert.deepEqual(
      compile({}, "clash-meta", raw),
      compileTemplate(input, raw).plan,
    );
  }
  assert.deepEqual(compile({}, "uri"), compileTemplate(input, template).plan);
});

test("owner restrictions prune the manual choices and all automatic alternatives", () => {
  const restricted = input.map((n, i) =>
    i === 0 ? { ...n, blocked_hostnames: ["blocked.example.invalid"] } : n,
  );
  const { plan } = prepareRoutedRecipe(
    restricted,
    compile({ by_region: true }),
  );
  const dest = plan.rules[0].policy;
  assert.equal(dest.kind, "group");
  const policies = [dest] as (typeof plan.groups)[number]["members"];
  const refs = new Set<string>();
  for (const p of policies) {
    if (p.kind === "node") refs.add(p.ref);
    if (p.kind === "group")
      policies.push(...plan.groups.find((g) => g.id === p.id)!.members);
  }
  assert.deepEqual([...refs], [b.ref]);
});

test("optional groups leave room for mandatory owner restrictions", () => {
  const restricted = input.map((n, i) =>
    i === 0 ? { ...n, blocked_hostnames: ["blocked.example.invalid"] } : n,
  );
  for (const type of ["fallback", "select"]) {
    const groups = [
      { id: "daily", name: "Daily", type, members: [b, a] },
      ...Array.from({ length: 98 }, (_, i) => ({
        ...template.groups[1],
        id: "other-" + i,
      })),
    ];
    const { plan } = compileTemplate(restricted, {
      ...template,
      groups,
      rules: [{ type: "MATCH", policy: daily }],
    });
    const expected = prepareRoutedRecipe(restricted, plan).plan;
    assert.equal(expected.groups.length, 100);
    addClientGroups(plan, restricted, "clash-meta");
    const actual = prepareRoutedRecipe(restricted, plan).plan;
    assert.deepEqual(actual, expected);
    assert.deepEqual(actual.groups.at(-1)?.members, [b]);
  }
});
