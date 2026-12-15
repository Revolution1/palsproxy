import assert from "node:assert/strict";
import test from "node:test";
import { recipeTemplateSchema } from "@palsproxy/contracts";
import {
  appendGroups,
  bindSlot,
  portablePlan,
  regionPlan,
  reuseRules,
} from "../src/features/subscription-library/plan-reuse.ts";
import {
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
  const next = regionPlan(nodes, "Daily", "Unknown", "sing-box");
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
