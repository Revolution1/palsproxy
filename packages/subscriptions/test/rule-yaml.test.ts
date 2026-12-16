import assert from "node:assert/strict";
import test from "node:test";
import { formatRuleYaml, parseRuleYaml } from "../src/rule-yaml.ts";
import { customRoutingSchema } from "@palsproxy/contracts";

const groups = [
  { id: "daily", name: "美国主备" },
  { id: "office", name: "Office: O'Brien #1" },
  { id: "direct", name: "DIRECT" },
];
const ref =
  "11111111-1111-4111-8111-111111111111:22222222-2222-4222-8222-222222222222";
const parse = (input: string) => parseRuleYaml(input, groups, new Set([ref]));
test("compact YAML preserves rule order, comments and unambiguous group and node references", () => {
  const result = parse(`# company
rules:
  - 'DOMAIN,portal.example.com,Office: O''Brien #1' # exception
  - DOMAIN-SUFFIX,example.com,美国主备
  - IP-CIDR,10.0.0.0/8,node:${ref}
  - IP-CIDR6,::1/128,REJECT
  # local
  - GEOIP,CN,DIRECT
  - MATCH,group:direct`);
  assert.ok("rules" in result);
  const { rules } = result;
  assert.deepEqual(rules[0], {
    type: "DOMAIN",
    value: "portal.example.com",
    policy: { kind: "group", id: "office" },
    comment: "company\nexception",
  });
  assert.deepEqual(rules[2].policy, { kind: "node", ref });
  assert.deepEqual(rules[4].policy, { kind: "builtin", name: "DIRECT" });
  assert.equal(rules[4].comment, "local");
  assert.deepEqual(rules[5].policy, { kind: "group", id: "direct" });
  assert.deepEqual(parse(formatRuleYaml(rules, groups)), result);
  const custom = {
    groups: groups.map((g) => ({
      ...g,
      type: "select",
      members: [{ kind: "nodes" }],
    })),
    rules,
  };
  assert.deepEqual(customRoutingSchema.parse(custom), custom);
  assert.ok(
    !customRoutingSchema.safeParse({
      ...custom,
      rules: [{ ...rules[0], raw: "no" }],
    }).success,
  );
});
test("YAML reports source lines and rejects ambiguous or incomplete input without dropping rules", () => {
  assert.deepEqual(
    parse("# header\nrules:\n  - GEOIP,cn,DIRECT\n  - MATCH,DIRECT"),
    { error: "rule", line: 3 },
  );
  assert.deepEqual(parse("- DOMAIN,one.test,DIRECT\n- MATCH,missing"), {
    error: "outlet",
    line: 2,
  });
  assert.deepEqual(parse("- MATCH,DIRECT\n- MATCH,REJECT"), {
    error: "match",
    line: 1,
  });
  assert.deepEqual(parse("rules:\n  - DOMAIN-SUFFIX,example.com,DIRECT"), {
    error: "match",
    line: 2,
  });
  for (const input of [
    "rules: []",
    "- MATCH,node:unknown",
    "- GEOIP,CN,DIRECT,no-resolve\n- MATCH,DIRECT",
    "- &a MATCH,DIRECT\n- *a",
    "rules: [",
    "rules: [foo]\nproxies: []",
    "- MATCH,DIRECT\n---\n- MATCH,REJECT",
    "- MATCH,DIRECT # " + "x".repeat(513),
    "- DOMAIN,one.test,DIRECT\n".repeat(2000) + "- MATCH,DIRECT",
  ])
    assert.ok("error" in parse(input), input.slice(0, 60));
});
