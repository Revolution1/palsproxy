import assert from "node:assert/strict";
import test from "node:test";
import { dnsProfileSchema } from "@palsproxy/contracts";
import {
  dnsMatches,
  dnsPresets,
  dnsPreset,
  dnsForConditions,
  setDnsServer,
} from "../src/features/subscription-library/dns-model.ts";
test("DNS presets, route links and resolver renames keep existing exceptions and bind the right hostname", () => {
  for (const key of dnsPresets) dnsProfileSchema.parse(dnsPreset(key));
  const p = dnsProfileSchema.parse(dnsPreset("split"));
  const policy = { kind: "builtin" as const, name: "DIRECT" as const };
  const { profile, added } = dnsForConditions(
    p,
    [
      { type: "DOMAIN-SUFFIX", value: "LAN", policy },
      { type: "DOMAIN", value: "nas.lan", policy },
      { type: "RULE-SET", value: "gfwlist", policy },
      { type: "MATCH", policy },
    ],
    "domestic",
  );
  assert.ok(profile);
  assert.equal(added.length, 2);
  const v = setDnsServer(
    profile,
    "domestic",
    "China",
    profile.servers.domestic,
  );
  assert.equal(v["proxy-server"], "China");
  assert.equal(dnsMatches(v, "NAS.LAN.").server, "China");
  assert.equal(dnsMatches(v, "nas.lan").real, true);
  assert.equal(dnsMatches(v, "x.nas.lan").server, "local");
  assert.equal(dnsMatches(v, "xnaslan").unknown, true);
  assert.equal(dnsMatches(v, "xnaslan").rule, undefined);
  assert.equal(p.rules.length, 4);
});
