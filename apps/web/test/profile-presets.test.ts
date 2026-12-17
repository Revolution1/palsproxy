import test from "node:test";
import assert from "node:assert/strict";
import { customRoutingSchema } from "@palsproxy/contracts";
import {
  insertConditions,
  rulePresets,
} from "../src/features/subscription-library/profile-presets.ts";

test("rule presets preserve earlier choices, handle duplicate matches and keep the catch-all last", () => {
  const direct = { kind: "builtin", name: "DIRECT" } as const;
  const rules = [
    { type: "DOMAIN-SUFFIX", value: "LOCAL", policy: direct, comment: "keep" },
    { type: "MATCH", policy: direct },
  ] as const;
  const group = { kind: "group", id: "route" } as const;
  const all = Object.values(rulePresets).flat();
  const next = insertConditions([...rules], all, group, false);
  assert.equal(next.added.length, all.length - 1);
  assert.equal(next.rules[0], rules[0]);
  assert.equal(next.rules.at(-1), rules[1]);
  assert.equal(insertConditions(next.rules, all, direct, true).added.length, 0);
  assert.deepEqual(
    customRoutingSchema.shape.rules.parse(next.rules),
    next.rules,
  );
});
