import { test } from "node:test";
import assert from "node:assert/strict";
import { upgradePlan } from "../src/features/subscription-library/upgrade-plan.ts";
import type { Plan } from "../src/features/subscription-library/local-routing.ts";
const base: Plan = {
  groups: [
    { name: "CN2", id: "a", type: "select", members: [{ kind: "nodes" }] },
    { name: "Office", id: "b", type: "select", members: [{ kind: "nodes" }] },
  ],
  rules: [{ type: "MATCH", policy: { kind: "group", id: "a" } }],
};
test("keeps local bindings while upgrading independent groups and rules", () => {
  const local = structuredClone(base),
    next = structuredClone(base);
  local.groups[0].members = [{ kind: "nodes", region: "US" }];
  next.groups[1].name = "New office";
  next.rules[0].policy = { kind: "group", id: "b" };
  const result = upgradePlan(base, local, next, {});
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.plan, {
    groups: [local.groups[0], next.groups[1]],
    rules: next.rules,
  });
});
test("conflicting group deletion and rule edits require individual choices", () => {
  const local = structuredClone(base),
    next = structuredClone(base);
  local.groups[0].name = "Los Angeles";
  local.rules[0].policy = { kind: "builtin", name: "REJECT" };
  next.groups.shift();
  next.rules[0].policy = { kind: "group", id: "b" };
  assert.ok(upgradePlan(base, local, next, { "group:a": "local" }).unresolved);
  const result = upgradePlan(base, local, next, {
    "group:a": "local",
    rules: "next",
  });
  assert.equal(result.unresolved, false);
  assert.deepEqual(result.conflicts, ["group:a", "rules"]);
  assert.deepEqual(result.plan.rules, next.rules);
  assert.ok(result.plan.groups.includes(local.groups[0]));
});
