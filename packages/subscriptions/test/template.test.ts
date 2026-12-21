import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { renderSubscription } from "../src/output.ts";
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

test("a purpose template selects an upstream group and rejects only its destinations when no candidate remains", () => {
  const daily = node("Everyday");
  const candidate = {
    ...node("Approved exit"),
    upstream_groups: ["Work"],
    tags: ["altlayer-infra"],
  };
  const purpose = {
    ...template,
    base: {},
    groups: [{
      id: "work", name: "Company", type: "select", on_empty: "reject",
      members: [{
        kind: "nodes",
        source_id: candidate.source_id,
        upstream_group: "Work",
        tag: "altlayer-infra",
      }],
    }, template.groups[0]],
    rules: [
      { type: "DOMAIN-SUFFIX", value: "company.example", policy: { kind: "group", id: "work" } },
      template.rules[1],
    ],
  };
  const both = compileTemplate([daily, candidate], purpose).plan;
  assert.equal(both.groups[0]?.members.length, 1);
  const changed = compileTemplate([daily, { ...candidate, tags: ["general"] }], purpose).plan;
  assert.deepEqual(changed.rules[0].policy, { kind: "builtin", name: "REJECT" });
  const onlyDaily = compileTemplate([daily], purpose).plan;
  assert.deepEqual(onlyDaily.rules[0].policy, { kind: "builtin", name: "REJECT" });
  assert.match(renderSubscription("clash-meta", [daily], onlyDaily), /DOMAIN-SUFFIX,company.example,REJECT/);
  assert.match(renderSubscription("surge", [daily], onlyDaily), /DOMAIN-SUFFIX,company.example,REJECT/);
  const sing = JSON.parse(renderSubscription("sing-box", [daily], onlyDaily));
  assert.deepEqual(sing.route.rules[0], { domain_suffix: ["company.example"], action: "reject" });
  assert.match(sing.route.final, /daily/);
  assert.throws(() => compileTemplate([daily], {
    ...purpose,
    groups: [{ ...purpose.groups[0], members: [{ kind: "nodes" }] }, purpose.groups[1]],
  }), { code: "invalid_recipe_template" });
});

test("nested selectors retain the restricted option when its last candidate disappears", () => {
  const daily = node("Daily");
  const work = { ...node("Office"), tags: ["work"] };
  const officeRef = { kind: "group", id: "office" };
  const policy = {
    ...template, base: {},
    groups: [
      { ...template.groups[0], members: [{ kind: "nodes" }, officeRef] },
      { id: "office", name: "Office", type: "select", on_empty: "reject", members: [{ kind: "nodes", tag: "work" }] },
    ],
    rules: [
      { type: "DOMAIN", value: "corp.example", policy: officeRef },
      template.rules[1],
    ],
  };
  const available = compileTemplate([daily, work], policy).plan;
  assert.deepEqual(available.groups[1].members, [{ kind: "node", ref: work.source_id + ":" + work.node_id }]);
  const empty = compileTemplate([daily], policy).plan;
  const mihomo = parse(renderSubscription("clash-meta", [daily], empty));
  assert.deepEqual(mihomo["proxy-groups"].map((group: { proxies: string[] }) => group.proxies),
    [[mihomo.proxies[0].name, "G-office Office"], ["REJECT"]]);
  assert.deepEqual(mihomo.rules, ["DOMAIN,corp.example,REJECT", "MATCH,G-daily Daily"]);
  const sing = JSON.parse(renderSubscription("sing-box", [daily], empty));
  assert.deepEqual(sing.outbounds.find((item: { tag: string }) => item.tag === "G-office Office").outbounds, ["REJECT"]);
  assert.equal(sing.route.rules[0].action, "reject");
  assert.equal(sing.route.final, "G-daily Daily");
  const surge = renderSubscription("surge", [daily], empty);
  assert.match(surge, /G-office Office = select, REJECT/);
  assert.match(surge, /DOMAIN,corp.example,REJECT\nFINAL,G-daily Daily/);
  assert.throws(() => compileTemplate([daily], {
    ...policy, rules: [{ type: "MATCH", policy: officeRef }],
  }), { code: "template_input_unavailable" });
  assert.throws(() => compileTemplate([daily], {
    ...policy, groups: [policy.groups[1], { ...policy.groups[0], id: "office" }],
  }), { code: "duplicate_group_reference" });
});

test("a template can put a country rule before its own fallback", () => {
  const cfg = parse(renderTemplateMihomo([node("one")], {
    ...template,
    rules: [
      { type: "GEOIP", value: "CN", policy: { kind: "builtin", name: "DIRECT" } },
      template.rules[1],
    ],
  }));
  assert.deepEqual(cfg.rules, ["GEOIP,CN,DIRECT", "MATCH,G-daily Daily"]);
});

test("optional source removal keeps remaining node-only outlets, never a direct fallback", () => {
  const a = node("one"), b = node("two");
  const sources = [{ source_id: b.source_id, required: false, source_alias: "second", selector: { mode: "all" as const } }];
  const first = {kind:"nodes", source_id:a.source_id};
  const compile = (members:unknown[]) => compileTemplate([a], {
    ...template, groups:[{...template.groups[0], type:"fallback", members}],
  }, undefined, {}, sources);
  for (const member of [
    {kind:"node",ref:b.source_id+":"+b.node_id},
    {kind:"nodes",source_alias:"second"}, {kind:"nodes",source_id:b.source_id},
  ]) {
    assert.equal(compile([first,member]).plan.groups[0].members.length,1);
    assert.throws(()=>compile([member]),{code:"template_input_unavailable"});
    assert.throws(()=>compile([member,{kind:"builtin",name:"DIRECT"}]));
  }
  assert.throws(()=>compile([first,{kind:"nodes",source_alias:"misspelled"}]),{code:"template_input_unavailable"});
  sources[0].required = true;
  assert.throws(()=>compile([first,{kind:"nodes",source_alias:"second"}]),{code:"template_input_unavailable"});
});

test("regional groups reuse the surviving probe URL for both Surge targets", () => {
  const input = [{ ...node("A"), region: "US" }, { ...node("B"), region: null }];
  const url = "https://cp.cloudflare.com/generate_204";
  const { plan } = compileTemplate(input, {
    ...template,
    groups: [
      { ...template.groups[0], members: [
        { kind: "nodes", group_by_region: true }, { kind: "group", id: "backup" },
      ] },
      { id: "backup", name: "Backup", type: "fallback", url, members: [{ kind: "nodes" }] },
    ],
  });
  assert.equal(plan.groups.find(g => g.id === "region_unknown")?.url, undefined);
  for (const target of ["surge", "surge-mac"] as const) {
    assert.ok(renderSubscription(target, input, plan).includes("proxy-test-url = " + url));
  }
});

test("regional selectors refresh after pruning, keep unknowns, filters and explicit groups", () => {
  const a = {...node("A"),region:"US"}, b = {...node("B"),region:"JP"};
  const other = {...node("US"),region:null};
  const plan = {...template,groups:[
    {...template.groups[0],members:[{kind:"nodes",group_by_region:true,protocol:"ss"}]},
  ]};
  for (const [input, regions] of [
    [[a],["US"]], [[a,b,other],["JP","US","unknown"]], [[b],["JP"]],
  ] as const) {
    const result = compileTemplate(input,plan).plan;
    assert.deepEqual(result.groups.slice(1).map(g=>g.name),regions);
    assert.equal(result.nodes.length,input.length);
    for(const target of ["clash-meta","surge","sing-box"] as const)
      assert.ok(renderSubscription(target,[...input],result));
  }
});
