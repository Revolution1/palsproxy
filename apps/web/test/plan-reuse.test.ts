import assert from "node:assert/strict";
import test from "node:test";
import { recipeTemplateSchema } from "@palsproxy/contracts";
import {
  appendGroups,
  groupPlan,
  allSources,
  mapCopy,
  resolveSourceIds,
  bindSlot,
  portablePlan,
  regionPlan,
  regionalOptions,
  reuseRules,
} from "../src/features/subscription-library/plan-reuse.ts";
import {
  localChanges,
  simplePlan,
  usage,
  type Candidate,
  type Plan,
} from "../src/features/subscription-library/local-routing.ts";

const source_id = crypto.randomUUID();
const ref = source_id + ":" + crypto.randomUUID();
const base = simplePlan("Daily", "clash-meta");
const from: Plan = {
  groups: [
    {
      id: "daily",
      name: "Daily",
      type: "fallback",
      members: [
        { kind: "group", id: "sub" },
        { kind: "node", ref },
      ],
    },
    {
      id: "sub",
      name: "Primary",
      type: "select",
      members: [{ kind: "nodes", source_id, tag: "primary" }],
    },
  ],
  rules: [
    {
      type: "DOMAIN",
      value: "office.example.com",
      policy: { kind: "group", id: "daily" },
    },
    { type: "MATCH", policy: { kind: "node", ref } },
  ],
};

test("client selections stay local and retain choices while switched off", () => {
  const disabled = { enabled: false };
  assert.equal(localChanges(base, base, disabled), undefined);
  const options = { ...disabled, by_region: true, url_test: false };
  assert.deepEqual(localChanges(base, base, options), {
    groups: base.groups,
    client_groups: options,
  });
  assert.deepEqual(localChanges(from, base, disabled), {
    ...from,
    client_groups: disabled,
  });
  assert.deepEqual(localChanges(base, undefined, options), {
    ...base,
    client_groups: options,
  });
});

test("group imports include nested groups and remap collisions without modifying local routes", () => {
  const next = appendGroups(base, from, ["daily"]);
  assert.equal(next.groups.length, 3);
  assert.equal(next.groups[1].name, "Daily (2)");
  assert.notEqual(next.groups[1].id, "daily");
  assert.deepEqual(next.groups[1].members[0], {
    kind: "group",
    id: next.groups[2].id,
  });
  assert.deepEqual(next.rules, base.rules);
  assert.equal(base.groups.length, 1);
});
test("foreign rules require explicit mappings and an import by destination keeps the local MATCH", () => {
  const key = JSON.stringify(from.rules[0].policy);
  const choices = new Map([[key, "daily"]]);
  assert.equal(reuseRules(base, from, choices), undefined);
  const next = reuseRules(base, from, choices, key)!;
  assert.deepEqual(next.rules, [from.rules[0], ...base.rules]);
  choices.set(JSON.stringify(from.rules[1].policy), "daily");
  assert.equal(reuseRules(base, from, choices)?.rules.length, 2);
});
test("private plans replace fixed node policies and source ids with unbound slots", () => {
  const portable = recipeTemplateSchema.parse(portablePlan(from, "Fixed"));
  assert.ok(!JSON.stringify(portable).includes(source_id));
  assert.equal(portable.groups.length, 3);
  assert.deepEqual(
    portable.groups[2].members[0],
    portable.groups[0].members[1],
  );
  assert.equal(portable.rules[1].policy.kind, "group");
  assert.equal(usage(portable, []).missing.size, 3);
  const filter = portable.groups[1].members[0],
    fixed = portable.groups[0].members[1];
  assert.ok(
    filter.kind === "nodes" &&
      filter.source_alias &&
      fixed.kind === "nodes" &&
      fixed.source_alias,
  );
  const bound = bindSlot(
    bindSlot(portable, filter.source_alias, source_id),
    fixed.source_alias,
    ref,
  );
  assert.deepEqual(bound.groups.slice(0, 2), from.groups);
  assert.deepEqual(bound.groups[2].members[0], { kind: "node", ref });
});
test("region groups use matching candidates only, keeping unknowns explicit", () => {
  const nodes = ["US", "US", undefined, "JP"].map(
    (region, i) =>
      ({
        region,
        compatible: i !== 3,
        ref: source_id + ":" + crypto.randomUUID(),
      }) as Candidate,
  );
  const next = regionalOptions(nodes, "Daily", "Unknown", "sing-box");
  assert.equal(usage(regionPlan("sing-box", "Daily"), nodes).used.size, 3);
  assert.deepEqual(
    next.groups.map((g) => g.name),
    ["Daily", "US", "Unknown"],
  );
  assert.equal(
    next.rules.some((r) => r.type === "GEOIP"),
    false,
  );
  assert.equal(usage(next, nodes).used.size, 3);
});

test("candidate membership follows nested dynamic groups and deduplicates repeated paths", () => {
  const tokyo = { compatible: true, ref, source_id, region: "JP" } as Candidate;
  const jp: Plan["groups"][number] = {
    id: "jp",
    name: "Japan",
    type: "select",
    members: [{ kind: "nodes", region: "JP" }],
  };
  const parent: Plan["groups"][number] = {
    id: "us",
    name: "Work",
    type: "select",
    members: [{ kind: "group", id: "jp" }],
  };
  const current = { ...base, groups: [...base.groups, parent, jp] };
  const model = usage(current, [tokyo]);
  assert.equal(model.used.size, 1);
  assert.deepEqual(
    [...model.sourceUsage.get(source_id)!],
    ["Daily", "Work", "Japan"],
  );
  assert.deepEqual([...model.groups.get("us")!.keys()], [ref]);
  assert.deepEqual(
    [...usage(current, [{ ...tokyo, region: "US" }]).missing],
    ["Japan"],
  );
});

test("copy only selected groups, translate references in the donor namespace and keep upstream filters", () => {
  const src = crypto.randomUUID();
  const alias = "snow";
  const donor: Plan = {
    ...from,
    groups: [
      from.groups[0],
      {
        ...from.groups[1],
        members: [
          {
            kind: "nodes",
            source_alias: alias,
            region: "JP",
            upstream_group: "AI",
          },
        ],
      },
    ],
  };
  const resolved = resolveSourceIds(donor, [
    {
      source_alias: alias,
      source_id: src,
      selector: { mode: "all" },
      required: false,
    },
  ]);
  const group = groupPlan(resolved, "sub");
  assert.equal(group.groups.length, 1);
  assert.deepEqual(group.rules, [
    { type: "MATCH", policy: { kind: "group", id: "sub" } },
  ]);
  assert.equal(allSources(group), undefined);
  const nodes: Candidate[] = [
    {
      ref,
      source_id,
      tags: [],
      source_alias: alias,
      source: "other",
      name: "JP",
      region: "JP",
      compatible: true,
      upstream_groups: ["Japan"],
    },
  ];
  const first = mapCopy(group, nodes, new Map());
  const [key, need] = [...first.needs][0];
  assert.equal(need.choice, "");
  const choices = new Map<string, string>([[key, source_id]]);
  const mapped = mapCopy(group, nodes, choices);
  assert.equal(usage(mapped.mapped, nodes).missing.size, 1);
  choices.set([...mapped.upstream.keys()][0], "Japan");
  const ready = mapCopy(group, nodes, choices);
  assert.deepEqual(ready.mapped.groups[0].members, [
    { kind: "nodes", region: "JP", upstream_group: "Japan", source_id },
  ]);
  assert.equal(usage(ready.mapped, nodes).used.size, 1);
  assert.equal(
    usage(ready.mapped, [{ ...nodes[0], region: "HK" }]).used.size,
    0,
  );
  assert.equal(
    usage(ready.mapped, [{ ...nodes[0], upstream_groups: [] }]).used.size,
    0,
  );
  assert.equal(
    usage(ready.mapped, [
      { ...nodes[0], ref: source_id + ":" + crypto.randomUUID() },
    ]).used.size,
    1,
  );
});
test("portable groups keep nested dependencies and only broaden explicit cross-source filters", () => {
  assert.equal(groupPlan(from, "daily").groups.length, 2);
  assert.equal(allSources(from), undefined);
  const single = groupPlan(from, "sub");
  assert.deepEqual(allSources(single)?.groups[0].members, [
    { kind: "nodes", tag: "primary" },
  ]);
  single.groups[0] = {
    ...single.groups[0],
    members: [{ kind: "nodes", source_id }],
  };
  assert.equal(allSources(single), undefined);
  const slot = portablePlan(from, "fixed");
  assert.ok(
    [...mapCopy(slot, [], new Map()).needs.values()].every((n) => !n.choice),
  );
});
