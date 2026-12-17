import { test } from "node:test";
import assert from "node:assert/strict";
import {
  importClashTemplate,
  importedTemplate,
  groupIssue,
} from "../src/clash-template.ts";

const profile = `
mixed-port: 7890
secret: synthetic-token
proxies:
  - {name: private-name, type: ss, password: synthetic-secret, server: test.invalid}
proxy-providers:
  home: {url: https://test.invalid/private}
proxy-groups:
  - {name: Default, type: select, proxies: [CN2, DIRECT]}
  - {name: CN2, type: url-test, proxies: [private-name], use: [home], interval: 60, url: https://test.invalid/probe}
rules:
  - DOMAIN-SUFFIX,example.org,CN2 # synthetic-note
  - MATCH,Default
`;
test("Clash import preserves group references and policy order without carrying connections", async () => {
  const result = await importClashTemplate(profile);
  assert.equal(result.slots, 2);
  const edited = await importClashTemplate(
    profile.replace("example.org", "example.com"),
  );
  assert.deepEqual(edited.plan.groups, result.plan.groups);
  for (const mode of ["all", "rules"] as const) {
    const fixed = await importClashTemplate(
      profile.replace("MATCH,Default", "MATCH,private-name"),
      mode,
    );
    assert.doesNotMatch(JSON.stringify(fixed), /private-name/);
    assert.equal(fixed.plan.groups.at(-1)?.members[0].kind, "nodes");
  }
  assert.equal(result.ignored, 1);
  assert.ok(result.probeDefaults);
  assert.equal(result.plan.groups[1].interval, 60);
  const balanced = await importClashTemplate(profile.replace("url-test", "load-balance, strategy: round-robin"));
  assert.equal(importedTemplate(balanced).groups[1].strategy, "round-robin");
  const tpl = importedTemplate(result);
  assert.equal(tpl.base["mixed-port"], 7890);
  assert.deepEqual(tpl.groups[0].members[0], tpl.rules[0].policy);
  assert.deepEqual(tpl.rules.at(-1)?.policy, {
    kind: "group",
    id: tpl.groups[0].id,
  });
  assert.doesNotMatch(
    JSON.stringify(result),
    /private|test\.invalid|synthetic|home/,
  );
  assert.equal(
    (await importClashTemplate(profile)).plan.groups[0].id,
    tpl.groups[0].id,
  );
});
test("partial imports require explicit destinations and do not silently ignore unsupported rules", async () => {
  const remote = profile.replace(
    "DOMAIN-SUFFIX,example.org",
    "RULE-SET,foreign",
  );
  await assert.rejects(importClashTemplate(remote), {
    code: "remote",
    index: 1,
  });
  const groups = await importClashTemplate(remote, "groups");
  assert.throws(() => importedTemplate(groups), { code: "outlet" });
  const final = groups.plan.groups[1].id;
  assert.deepEqual(importedTemplate(groups, final).rules, [
    { type: "MATCH", policy: { kind: "group", id: final } },
  ]);
  const rules = await importClashTemplate(
    profile.replace("url-test", "load-balance"),
    "rules",
  );
  assert.equal(rules.slots, 2);
  assert.deepEqual(importedTemplate(rules).base, {});
});
test("rejects malformed, cyclic or ambiguous YAML rather than widening access", async () => {
  for (const [before, after, code] of [
    ["CN2, DIRECT", "Default, DIRECT", "cycle"],
    ["Default, type", "CN2, type", "duplicate"],
    ["url-test", "relay", "group"],
    ["interval: 60", "filter: foo", "group"],
    ["MATCH,Default", "MATCH,Missing", "outlet"],
    ["MATCH,Default", "DOMAIN,example.org,CN2", "match"],
    ["7890", "99999", "settings"],
    ["private-name]", "missing]", "outlet"],
    [
      "secret: synthetic-token",
      "secret: &key synthetic-token\ncopy: *key",
      "yaml",
    ],
  ])
    await assert.rejects(importClashTemplate(profile.replace(before, after)), {
      code,
    });
  const { plan } = await importClashTemplate(profile);
  assert.equal(
    groupIssue({ ...plan, groups: plan.groups.slice(0, 1) }),
    "outlet",
  );
});
