import test from "node:test";
import assert from "node:assert/strict";
import { customRoutingSchema, dnsCompatibility, resolveClientDns } from "@palsproxy/contracts";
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

test("GFWList slots in after explicit matches and before the country fallback", () => {
  const policy = {kind:"builtin",name:"DIRECT"} as const;
  const existing = [{type:"DOMAIN",value:"office.example",policy},
    {type:"GEOIP",value:"CN",policy},{type:"MATCH",policy}] as const;
  const next = insertConditions([...existing],rulePresets.gfw,{kind:"group",id:"daily"},"geoip");
  assert.deepEqual(next.rules.map(r=>r.type),["DOMAIN","RULE-SET","GEOIP","MATCH"]);
  assert.equal(insertConditions([...existing],rulePresets.gfw,policy,false).index,2);
});

test("MagicDNS targets a local resolver and real IPs without replacing existing policies", async () => {
  const {tailnetDns,advancedDns} = await import("../src/features/subscription-library/dns-model.ts");
  const base = advancedDns("recommended");
  const next = tailnetDns(base,"example.ts.net")!;
  assert.deepEqual(next.rules[0],{"domain-suffix":"example.ts.net",server:"local","fake-ip":false});
  assert.deepEqual(next.rules.slice(1),base.rules);
  assert.deepEqual(tailnetDns(next,"example.ts.net"),next);
  assert.equal(tailnetDns(next,"ts.net.example"),undefined);
  assert.equal(tailnetDns({...next,rules:[{...next.rules[0],server:"domestic"}]},"example.ts.net"),undefined);
});

test("the rule picker keeps the target-specific DNS resolved by both editors", async () => {
  const { advancedDns, tailnetDns } = await import("../src/features/subscription-library/dns-model.ts");
  for (const target of ["clash-meta", "surge", "surge-mac", "sing-box"]) {
    const dns = resolveClientDns("recommended", target);
    const profile = tailnetDns(advancedDns(dns), "");
    assert.ok(profile);
    assert.equal(profile.mode, target === "clash-meta" ? "fake-ip" : "redir-host");
    assert.equal(dnsCompatibility(profile, target), undefined);
    assert.equal(profile.rules[0]["domain-suffix"], "ts.net");
  }
});
