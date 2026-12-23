import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { blockedHostnamesSchema, sourcePurposesSchema, recipePlanSchema, type RouteIssue } from "@palsproxy/contracts";
import { builtinRecipe, recipeContext, recipeNodeRef, prepareRecipe } from "../src/recipe.ts";
import { renderSubscription } from "../src/output.ts";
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

test("destination CIDR rules keep the restricted policy across output encodings", () => {
  const nodes = [node("Private exit")];
  const base = plan(nodes);
  const draft = {
    ...base,
    rules: [
      { type: "IP-CIDR", value: "192.0.2.0/24", policy: { kind: "group", id: "main" } },
      { type: "IP-CIDR6", value: "2001:db8::/32", policy: { kind: "builtin", name: "REJECT" } },
      ...base.rules,
    ],
  };
  assert.deepEqual(parse(renderSubscription("clash-meta", nodes, draft)).rules.slice(0, 2), [
    "IP-CIDR,192.0.2.0/24,G-main DIRECT,no-resolve",
    "IP-CIDR6,2001:db8::/32,REJECT,no-resolve",
  ]);
  const sing = JSON.parse(renderSubscription("sing-box", nodes, draft));
  assert.deepEqual(sing.route.rules[0].ip_cidr, ["192.0.2.0/24"]);
  assert.deepEqual(sing.route.rules[1], { ip_cidr: ["2001:db8::/32"], action: "reject" });
  const surge = renderSubscription("surge", nodes, draft);
  assert(surge.includes("IP-CIDR6,2001:db8::/32,REJECT,no-resolve"));
  draft.rules[0].value = "192.0.2.0/33";
  assert.throws(() => renderSubscription("clash-meta", nodes, draft), { code: "invalid_recipe_plan" });
});

test("the built-in plan combines recognized upstream candidate groups without inferring a routing policy", () => {
  const one = { ...node("First"), upstream_groups: ["🤖 AI"] };
  const two = { ...node("Second"), upstream_groups: ["OpenAI", "流媒体"] };
  const unknown = node("Unknown");
  const nodes = [one, two, unknown];
  const output = parse(renderSubscription("clash-meta", nodes));
  assert.ok(output.rules.includes("DOMAIN-SUFFIX,openai.com,PalsProxy"));
  assert.deepEqual(output["proxy-groups"].slice(1,3).map((group: { name: string; proxies: string[] }) => [group.name, group.proxies.length]), [
    ["G-ai AI candidates", 2], ["G-streaming Streaming candidates", 1],
  ]);
  const sing = JSON.parse(renderSubscription("sing-box", nodes));
  assert.equal(sing.outbounds.find((outbound: { tag: string }) => outbound.tag.includes("AI candidates")).outbounds.length, 2);
  assert.match(renderSubscription("surge", nodes), /AI candidates = select/);
});

test("the default plan routes exact declared destinations only through declaring nodes", () => {
  const first = {
    ...node("Declared"),
    upstream_groups: Array.from({ length: 16 }, (_, index) => "Local " + index),
    upstream_routes: [
      { hostname: "ai.example", purpose: "ai" as const },
      { hostname: "conflict.example", purpose: "ai" as const },
    ],
  };
  const second = {
    ...node("Other"),
    upstream_groups: ["AI", "Media"],
    upstream_routes: [{ hostname: "conflict.example", purpose: "streaming" as const }],
  };
  const nodes = [first, second];
  const mihomo = parse(renderSubscription("clash-meta", nodes));
  const [type, hostname, group] = mihomo.rules[0].split(",");
  assert.equal(type, "DOMAIN");
  assert.equal(hostname, "ai.example");
  assert.deepEqual(mihomo.rules.slice(-2), ["GEOIP,CN,DIRECT", "MATCH,PalsProxy"]);
  const chosen = mihomo["proxy-groups"].find((item: { name: string }) => item.name === group);
  assert.deepEqual(chosen.proxies, [mihomo.proxies[0].name]);
  const ai = mihomo["proxy-groups"].find((item: { name: string }) => item.name === "G-ai AI candidates");
  assert.deepEqual(ai.proxies, mihomo.proxies.map((proxy: { name: string }) => proxy.name));
  const sing = JSON.parse(renderSubscription("sing-box", nodes));
  assert.deepEqual(sing.route.rules[0].domain, ["ai.example"]);
  assert.match(renderSubscription("surge", nodes), /DOMAIN,ai\.example,.+/);
  assert.deepEqual(parse(renderSubscription("clash-meta", [second])).rules[0].split(",").slice(0, 2),
    ["DOMAIN", "conflict.example"]);
});

test("owner host limits prune nested selectors and override a script that selects the prohibited node", () => {
  const denied = { ...node("Restricted"), blocked_hostnames: ["ai.example.com"] };
  const allowed = node("Allowed");
  const nodes = [denied, allowed];
  const draft = recipePlanSchema.parse(plan(nodes));
  draft.groups.push({
    id: "nested", name: "Nested", type: "select",
    members: [{ kind: "group", id: "main" }],
  });
  draft.rules = [{ type: "MATCH", policy: { kind: "group", id: "nested" } }];
  const mihomo = parse(renderSubscription("clash-meta", nodes, draft));
  const groups = new Map<string, string[]>(mihomo["proxy-groups"].map(
    (group: { name: string; proxies: string[] }) => [group.name, group.proxies],
  ));
  const matched = mihomo.rules[0].split(",")[2];
  assert.deepEqual(groups.get(groups.get(matched)![0]), [mihomo.proxies[1].name]);
  assert.equal(mihomo.rules.at(-1), "MATCH,G-nested Nested");

  draft.rules.unshift({
    type: "DOMAIN-SUFFIX", value: "example.com",
    policy: { kind: "node", ref: recipeNodeRef(denied) },
  });
  const sing = JSON.parse(renderSubscription("sing-box", nodes, draft));
  assert.deepEqual(sing.route.rules[0], { domain: ["ai.example.com"], action: "reject" });
  for (const appendNodeId of [false, true]) {
    const surge = renderSubscription("surge", nodes, draft, {}, { appendNodeId });
    const policy = surge.split("[Proxy]\n")[1].split(" = ")[0];
    if (appendNodeId) assert.match(policy, /^Restricted \[[0-9a-f]{8}\]$/);
    else assert.equal(policy, "Restricted");
    const rules = surge.split("[Rule]\n")[1].split("\n");
    assert.deepEqual(rules.slice(0, 2), [
      "DOMAIN,ai.example.com,REJECT",
      "DOMAIN-SUFFIX,example.com," + policy,
    ]);
  }
});

test("overlapping owner ranges prune the matching personal rule and preserve first-match precedence", () => {
  const blocked_hostnames = blockedHostnamesSchema.parse([".CORP.EXAMPLE", "192.0.2.0/24", "2001:0db8::/32"]);
  assert.equal(blocked_hostnames[2], "2001:db8::/32");
  assert.equal(blockedHostnamesSchema.safeParse(["192.0.2.1/24"]).success, false);
  const a = { ...node("A"), blocked_hostnames };
  const b = { ...node("B"), blocked_hostnames: ["git.corp.example", "192.0.2.128/25"] };
  const nodes = [a, b];
  const draft = recipePlanSchema.parse(plan(nodes));
  const preferA = { kind: "node" as const, ref: recipeNodeRef(a) };
  draft.rules = [
    { type: "DOMAIN", value: "api.corp.example", policy: preferA },
    { type: "DOMAIN-SUFFIX", value: "eng.corp.example", policy: { kind: "builtin", name: "DIRECT" } },
    { type: "DOMAIN", value: "git.eng.corp.example", policy: preferA },
    { type: "IP-CIDR6", value: "2001:db8:1::/48", policy: preferA },
    { type: "MATCH", policy: { kind: "group", id: "main" } },
  ];
  const mihomo = parse(renderSubscription("clash-meta", nodes, draft));
  const rules: string[] = mihomo.rules;
  const find = (prefix: string) => rules.find((r) => r.startsWith(prefix + ","))!.split(",")[2];
  assert.equal(find("DOMAIN,api.corp.example"), "REJECT");
  assert.equal(find("DOMAIN,git.corp.example"), "REJECT");
  assert.equal(find("DOMAIN,git.eng.corp.example"), "DIRECT");
  const permitted = find("DOMAIN-SUFFIX,corp.example");
  assert.deepEqual(mihomo["proxy-groups"].find((g: {name: string}) => g.name === permitted).proxies, [mihomo.proxies[1].name]);
  assert.equal(find("IP-CIDR,192.0.2.128/25"), "REJECT");
  assert.equal(find("IP-CIDR,192.0.2.0/24"), permitted);
  assert.equal(find("IP-CIDR6,2001:db8:1::/48"), "REJECT");
  assert.equal(find("IP-CIDR6,2001:db8::/32"), permitted);
  assert.ok(rules.indexOf("DOMAIN,git.corp.example,REJECT") < rules.indexOf("DOMAIN-SUFFIX,corp.example," + permitted));
  assert.ok(rules.indexOf("IP-CIDR,192.0.2.128/25,REJECT,no-resolve") < rules.indexOf("IP-CIDR,192.0.2.0/24," + permitted + ",no-resolve"));
  assert.equal(rules.at(-1), "MATCH,G-main DIRECT");
});

test("source purposes combine only declaring candidates and keep unmatched or conflicting private routes blocked", () => {
  const hostname = "git.corp.example", rule = { name: "Company Infra", hostname, tag: "office" };
  const office = { ...node("Office"), tags: ["office"], source_purposes: [rule] };
  const peer = { ...node("Second office"), tags: ["office"], source_purposes: [rule] };
  const ordinary = { ...node("Public"), tags: ["office"], upstream_groups: ["AI"],
    upstream_routes: [{ purpose: "ai" as const, hostname }] };
  const inputs = [ordinary, office, peer];
  const recipe = builtinRecipe(inputs);
  const selected = recipe.groups.find((group) => group.name === rule.name)!;
  assert.deepEqual(selected.members.map((member) => member.kind === "node" && member.ref),
    [recipeNodeRef(office), recipeNodeRef(peer)]);
  assert.deepEqual(recipe.rules[0].policy, { kind: "group", id: selected.id });
  for (const declarations of [inputs, [office, { ...peer, source_purposes: [{ ...rule, name: "Other" }] }]]) {
    const remaining = declarations === inputs ? [ordinary] : inputs;
    const restricted = builtinRecipe(remaining, declarations);
    assert.deepEqual(restricted.rules[0].policy, { kind: "builtin", name: "REJECT" });
    assert.match(renderSubscription("surge", remaining, restricted), /DOMAIN,git\.corp\.example,REJECT/);
    assert.equal(JSON.parse(renderSubscription("sing-box", remaining, builtinRecipe(remaining, declarations, undefined, undefined, "sing-box"))).route.rules[0].action, "reject");
    assert.deepEqual(parse(renderSubscription("clash-meta", remaining, restricted)).rules.filter((r: string) => r.includes("git.corp.example") || r.startsWith("MATCH,")),
      ["DOMAIN,git.corp.example,REJECT", "MATCH,PalsProxy"]);
  }
});

test("owner domain and network purposes prioritize narrower targets and validate the network boundary", () => {
  const rules = sourcePurposesSchema.parse([
    { name: "Company", suffix: "corp.example" },
    { name: "Lab", suffix: "lab.corp.example", tag: "lab" },
    { name: "Git", hostname: "git.lab.corp.example" },
    { name: "Company", cidr: "10.0.0.0/8" },
    { name: "Lab", cidr: "10.8.0.0/16", tag: "lab" },
    { name: "IPv6", cidr: "2001:0DB8:0:0::/64" },
  ]);
  for (const invalid of [
    [{ name: "Ambiguous", hostname: "corp.example", suffix: "corp.example" }],
    [{ name: "Host bits", cidr: "10.8.1.1/16" }],
    [{ name: "Invalid prefix", cidr: "2001:db8::/129" }],
    [...rules, { name: "Duplicate", cidr: "2001:db8::/64" }],
  ]) assert.equal(sourcePurposesSchema.safeParse(invalid).success, false);
  const office = { ...node("Private"), source_purposes: rules };
  const publicNode = { ...node("Ordinary"), upstream_groups: ["AI"], upstream_routes: [
    { hostname: "public.corp.example", purpose: "ai" as const },
    { hostname: "notcorp.example", purpose: "ai" as const },
  ] };
  const inputs = [publicNode, office];
  const issues: RouteIssue[] = [];
  const recipe = builtinRecipe(inputs, inputs, issues, undefined, "sing-box");
  const sing = JSON.parse(renderSubscription("sing-box", inputs, recipe)).route.rules;
  assert.deepEqual(sing.slice(0, 7).map((r: { domain?: string[]; domain_suffix?: string[]; ip_cidr?: string[] }) =>
    (r.domain ?? r.domain_suffix ?? r.ip_cidr)![0]), [
      "notcorp.example", "git.lab.corp.example", "lab.corp.example", "corp.example",
      "2001:db8::/64", "10.8.0.0/16", "10.0.0.0/8",
  ]);
  assert.deepEqual(issues, [
    { suffix: "lab.corp.example", reason: "no_eligible_candidate" },
    { cidr: "10.8.0.0/16", reason: "no_eligible_candidate" },
  ]);
  assert.equal(sing[2].action, "reject");
  assert.equal(sing[5].action, "reject");
  for (const format of ["clash-meta", "surge"] as const) {
    const text = renderSubscription(format, inputs, recipe);
    assert.match(text, /DOMAIN-SUFFIX,lab\.corp\.example,REJECT/);
    assert.match(text, /IP-CIDR,10\.8\.0\.0\/16,REJECT,no-resolve/);
    assert.match(text, /IP-CIDR6,2001:db8::\/64,G-[^,]+,no-resolve/);
  }
});

test("GEOIP is explicit in custom plans and never an unconditional sing-box route", () => {
  const nodes = [node("One")];
  const base = plan(nodes);
  const geo = { type: "GEOIP", value: "US", policy: { kind: "builtin", name: "REJECT" } };
  const custom = { ...base, rules: [geo, ...base.rules] };
  const yaml = parse(renderMihomo(nodes, custom));
  assert.equal(yaml.rules[0], "GEOIP,US,REJECT");
  assert.equal(yaml.rules.length, custom.rules.length);
  assert.match(renderSubscription("surge", nodes, custom), /GEOIP,US,REJECT/);
  assert.throws(() => renderSubscription("sing-box", nodes, custom), { code: "sing_box_unsupported_geoip" });
  for (const value of ["C", "CHN", "cn", "CN,DIRECT", "CN\nMATCH"]) {
    assert.equal(recipePlanSchema.safeParse({ ...custom, rules: [{ ...geo, value }, ...base.rules] }).success, false);
  }
  const sing = JSON.parse(renderSubscription("sing-box", nodes));
  assert.ok(sing.route.rules.some((r: {domain_suffix?: string[]}) => r.domain_suffix?.includes("cn")));
  assert.ok(sing.route.rules.every((r: Record<string, unknown>) => r.domain_suffix || r.ip_cidr));
  assert.equal(sing.route.final, "G-default PalsProxy");
});

test("auto routing without a matching region uses the admitted default group in all profiles", () => {
  const nodes = [node("Unclassified")];
  const clash = parse(renderSubscription("clash-meta", nodes));
  const surge = renderSubscription("surge", nodes).split("\n");
  const sing = JSON.parse(renderSubscription("sing-box", nodes));
  for (const service of [
    "openai.com", "claude.ai", "gemini.google.com", "tiktok.com",
    "netflix.com", "disneyplus.com", "youtube.com", "steampowered.com",
  ]) {
    assert.ok(clash.rules.includes("DOMAIN-SUFFIX," + service + ",PalsProxy"));
    assert.ok(surge.includes("DOMAIN-SUFFIX," + service + ",G-default PalsProxy"));
    assert.equal(sing.route.rules.find((rule: {domain_suffix?: string[]}) =>
      rule.domain_suffix?.includes(service))?.outbound, sing.route.final);
  }
  const restricted = [{ ...nodes[0], blocked_hostnames: ["chat.openai.com"] }];
  const rules = parse(renderSubscription("clash-meta", restricted)).rules;
  assert.ok(rules.indexOf("DOMAIN,chat.openai.com,REJECT") >= 0);
  assert.ok(rules.indexOf("DOMAIN,chat.openai.com,REJECT") <
    rules.indexOf("DOMAIN-SUFFIX,openai.com,PalsProxy"));
});

test("smart routing falls back after pruning but keeps explicit regions and exact restrictions strict", () => {
  const us = node("美国 CN2 GIA");
  const second = node("🇺🇸 Los Angeles");
  const jp = node("日本东京 01");
  const hk = { ...node("US 3"), region: "HK", upstream_routes: [{ hostname: "chat.openai.com", purpose: "ai" as const }] };
  const ambiguous = node("HK → SG");
  assert.equal(recipeContext([node("GCP-Sgp Trj-ws-tls-2")]).nodes[0].region, "SG");
  const input = [us, second, jp, hk, ambiguous];
  assert.deepEqual(recipeContext(input).nodes.map(n => n.region), ["US","US","JP","HK",undefined]);
  const prefs = { netflix: "JP", disney: "HK" };
  const plan = builtinRecipe(input, input, [], [], "clash-meta", prefs);
  const policyFor = (p: typeof plan, value:string) => p.rules.find(r => r.type !== "MATCH" && r.value === value)?.policy;
  const refs = (id:string):string[] => plan.groups.find(g=>g.id===id)!.members.flatMap(m =>
    m.kind==="node" ? [m.ref] : m.kind==="group" ? refs(m.id) : []);
  assert.deepEqual(new Set(refs("openai")), new Set([recipeNodeRef(us),recipeNodeRef(second)]));
  assert.equal(plan.groups.find(g=>g.id==="stable-US")?.type,"fallback");
  assert.deepEqual(refs("service-netflix"),[recipeNodeRef(jp)]);
  assert.deepEqual(refs("service-disney"),[recipeNodeRef(hk)]);
  // An ineligible airport hint must not shadow the eligible service suffix.
  assert.equal(policyFor(plan,"chat.openai.com"),undefined);
  assert.deepEqual(policyFor(plan,"openai.com"),{kind:"group",id:"openai"});
  const pruned = builtinRecipe([hk,ambiguous],input,[],[],"clash-meta",prefs);
  for(const value of ["openai.com","anthropic.com","gemini.google.com"])
    assert.deepEqual(policyFor(pruned,value),{kind:"group",id:"default"});
  assert.equal(policyFor(pruned,"chat.openai.com"),undefined);
  for(const value of ["netflix.com"])
    assert.deepEqual(policyFor(pruned,value),{kind:"builtin",name:"REJECT"});
  const pinned = builtinRecipe([hk],input,[],[],"clash-meta",{openai:"US"});
  assert.deepEqual(policyFor(pinned,"chat.openai.com"),{kind:"builtin",name:"REJECT"});
  assert.deepEqual(policyFor(pinned,"openai.com"),{kind:"builtin",name:"REJECT"});
  assert.equal(pruned.rules.at(-1)?.type,"MATCH");
  const sing=builtinRecipe(input,input,[],[],"sing-box",prefs);
  assert(!sing.groups.some(g=>g.type==="fallback"));
  assert.ok(sing.groups.some(g=>g.type==="url-test"));
});

test("exchange routing stays in one region per platform across sources and admission changes", () => {
  const us = node("US"), hk = node("HK"), jp = node("Tokyo"), sg = node("Singapore");
  const tw = node("Taipei"), second = node("TW 2");
  // Imported exact rules must not split account traffic from the exchange group.
  us.upstream_routes = [{ hostname: "api.binance.com", purpose: "ai" }];
  jp.upstream_routes = [{ hostname: "stream.bybit.com", purpose: "streaming" }];
  const nodes = [us, hk, jp, sg, tw, second];
  const prefs = { okx: "SG", bitget: "JP" };
  const plan = builtinRecipe(nodes, nodes, [], [], "clash-meta", prefs);
  const members = (id: string) => plan.groups.find(g => g.id === id)!.members;
  const group = (id: string) => ({ kind: "group", id });
  const point = (n: RenderNode) => ({ kind: "node", ref: recipeNodeRef(n) });
  assert.deepEqual(members("binance"), [group("stable-TW"), group("region-TW")]);
  assert.deepEqual(members("bybit"), members("binance"));
  assert.deepEqual(members("stable-TW"), [point(tw), point(second)]);
  assert.equal(plan.groups.find(g => g.id === "stable-TW")!.type, "fallback");
  assert.deepEqual(members("okx"), [point(sg)]);
  assert.deepEqual(members("bitget"), [point(jp)]);
  const yaml = parse(renderMihomo(nodes, plan));
  assert.equal(yaml.mode, "rule");
  for (const host of ["native.binance.info", "stream.binance.info", "nbstream.binance.info", "static.bscdnweb.com"]) {
    const first = plan.rules.find(rule => rule.type === "MATCH" ||
      (rule.type === "DOMAIN" && host === rule.value) ||
      (rule.type === "DOMAIN-SUFFIX" && host.endsWith("." + rule.value)));
    assert.deepEqual(first?.policy, group("binance"));
  }
  for (const [id, count, ...examples] of [
    ["binance", 45, "binance.net", "binanceapi.com", "bnbstatic.com", "bsappapi.cc",
      "binancezh.link", "bnappzh.com", "saasexch.com", "bmwweb.solutions"],
    ["okx", 8, "okex.com", "okx-dns1.com", "okx.com.cdn.cloudflare.net"],
    ["bybit", 16, "bybit.com", "bytick.com", "bybit.ada.support", "bybitglobal.com", "byapps.net"],
    ["bitget", 5, "bitget.com", "bitget.site", "img.bgstatic.com"],
  ] as const) {
    const suffixes = plan.rules.flatMap(r => r.type === "DOMAIN-SUFFIX" && r.policy.kind === "group" &&
      r.policy.id === id ? [r.value] : []);
    assert.equal(suffixes.length, count);
    assert.equal(new Set(suffixes).size, count);
    for (const value of examples) assert(suffixes.includes(value), value);
    for (const other of ["binance.us", "bybit.eu", "bybit.kz", "bnbchain.org", "oklink.com",
      "cdn.cloudflare.net", "bgstatic.com", "ada.support", "appsflyersdk.com"])
      assert(!suffixes.some(s => other === s || other.endsWith("." + s)));
  }
  assert(!yaml.rules.some((s: string) => /api\.binance\.com|stream\.bybit\.com|binance\.us/.test(s)));
  assert.match(renderSubscription("surge", nodes, plan), /DOMAIN-SUFFIX,binance\.com,G-binance Binance/);
  const sing = builtinRecipe(nodes, nodes, [], [], "sing-box", prefs);
  assert(!sing.groups.some(g => g.type === "fallback"));
  assert.deepEqual(sing.groups.find(g => g.id === "binance")!.members, [group("region-TW")]);
  const pruned = builtinRecipe([us, hk, jp], nodes, [], [], "clash-meta", prefs);
  assert.deepEqual(pruned.groups.find(g => g.id === "binance")!.members, [point(jp)]);
  assert.deepEqual(pruned.rules.find(r => r.type === "DOMAIN-SUFFIX" && r.value === "okx.com")?.policy,
    { kind: "builtin", name: "REJECT" });
  const noPreferred = builtinRecipe([hk, us]);
  assert.deepEqual(noPreferred.rules.find(r => r.type === "DOMAIN-SUFFIX" && r.value === "binance.com")?.policy, group("default"));
  const restricted = { ...tw, blocked_hostnames: ["api.binance.com"] };
  assert.match(renderMihomo([restricted]), /DOMAIN,api\.binance\.com,REJECT/);
  const owner = { ...sg, source_purposes: [{ name: "Private", suffix: "binance.com" }] };
  const owned = builtinRecipe([owner, tw]);
  assert.deepEqual(owned.rules.filter(r => r.type === "DOMAIN-SUFFIX" && r.value === "binance.com"),
    [{ type: "DOMAIN-SUFFIX", value: "binance.com", policy: group(owned.groups.find(g => g.name === "Private")!.id) }]);
});

test("smart routing keeps service endpoints together without capturing unrelated tenants", () => {
  const rules = builtinRecipe([node("US 1")]).rules;
  const group = (v:string) => rules.find(r=>r.type!=="MATCH" && r.value===v)?.policy;
  for (const [domain,id] of [
    ["oaistatsig.com","openai"], ["cloudcode-pa.googleapis.com","gemini"],
    ["youtubei.googleapis.com","service-youtube"], ["cdn-apple.com","apple"],
    ["icloud-content.com","apple"], ["microsoftonline.com","microsoft"],
    ["office365.com","microsoft"], ["live.com","microsoft"],
    ["91.108.4.0/22","telegram"], ["2001:b28:f23d::/48","telegram"],
  ]) assert.deepEqual(group(domain),{kind:"group",id});
  for (const shared of ["googleapis.com","aliyuncs.com","cloudflare.com","windows.net"])
    assert.equal(group(shared),undefined);
  for (const host of ["meituan.com","netease.com","douban.com","aliyun.com","b23.tv"])
    assert.deepEqual(group(host), {kind:"builtin",name:"DIRECT"});
  assert.equal(new Set(rules.map(r=>r.type==="MATCH"?r.type:r.type+r.value)).size,rules.length);
});

test("only explicit local tailnet DNS with real IPs adds shared addresses to smart routing", async () => {
  const { recommendedDns } = await import("@palsproxy/contracts");
  const dns = recommendedDns("clash-meta");
  const input = [node("US")];
  function direct() {
    return builtinRecipe(input,input,[],[],"clash-meta",{dns}).rules
      .filter(r => r.type !== "MATCH" && ["100.64.0.0/10","example.ts.net"].includes(r.value));
  }
  assert.equal(direct().length,0);
  dns.rules.unshift({"domain-suffix":"example.ts.net",server:"local"});
  assert.equal(direct().length,0);
  dns.rules[0]["fake-ip"] = false;
  assert.deepEqual(direct().map(r=>r.policy),Array(2).fill({kind:"builtin",name:"DIRECT"}));
  dns.rules[0].server = "domestic";
  assert.equal(direct().length,0);
});
