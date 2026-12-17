import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "yaml";
import { clientDnsSchema, customRuleSchema } from "@palsproxy/contracts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";
import { compileTemplate } from "../src/template.ts";
import {
  formatSubscriptionYaml,
  parseSubscriptionYaml,
} from "../src/subscription-yaml.ts";

const id = crypto.randomUUID();
const nodes = ["n.example.org", "10.2.3.4", "2001:db8::3", "N.example.org"].map(
  (server, i) => ({
    source_id: id,
    node_id: crypto.randomUUID(),
    node: {
      protocol: "http" as const,
      name: "Node" + i,
      server,
      port: 8080,
      tls: false,
      udp: false as const,
      username: "",
      password: "",
    },
  }),
);
const policy = { kind: "group", id: "daily" } as const;
const direct = { kind: "builtin", name: "DIRECT" } as const;
const draft = {
  groups: [
    {
      id: "daily",
      name: "Daily",
      type: "select" as const,
      members: [{ kind: "nodes" as const }],
    },
  ],
  rules: [
    {
      type: "RULE-SET" as const,
      value: "proxy-servers" as const,
      policy: direct,
    },
    { type: "RULE-SET" as const, value: "gfwlist" as const, policy },
    { type: "MATCH" as const, policy: direct },
  ],
};
const { plan } = compileTemplate(nodes, { schema_version: 1, ...draft });
test("subscription DNS and built-in rule references round-trip, arbitrary remote URLs stay invalid", () => {
  const doc = {
    inputs: [
      { source_id: id, selector: { mode: "all" as const }, required: true },
    ],
    dns: "cloudflare-doh",
    plan: draft,
  };
  const yaml = formatSubscriptionYaml(doc);
  assert.deepEqual(parseSubscriptionYaml(yaml, true), { draft: doc });
  assert.equal(
    "error" in
      parseSubscriptionYaml(
        yaml.replace("cloudflare-doh", "https://dns.invalid/"),
        true,
      ),
    true,
  );
  assert.equal(
    customRuleSchema.safeParse({
      ...draft.rules[1],
      value: "https://example.org/",
    }).success,
    false,
  );
  assert.equal(clientDnsSchema.safeParse("1.1.1.1\n[Rule]").success, false);
});
test("profile settings use client-native downloads and expand only the exported server addresses", () => {
  const opts = { dns: "cloudflare-doh" };
  const m = parse(renderSubscription("clash-meta", nodes, plan, {}, opts));
  assert.equal(m["rule-providers"].gfwlist.interval, 86400);
  assert.deepEqual(m.rules.slice(0, 3), [
    "DOMAIN,n.example.org,DIRECT",
    "IP-CIDR,10.2.3.4/32,DIRECT,no-resolve",
    "IP-CIDR6,2001:db8::3/128,DIRECT,no-resolve",
  ]);
  assert.match(m.rules[3], /^RULE-SET,gfwlist,G-daily/);
  assert.deepEqual(m.dns.nameserver, ["https://1.1.1.1/dns-query"]);
  const surge = renderSubscription("surge", nodes, plan, {}, opts);
  assert.match(surge, /encrypted-dns-server = https:\/\/1.1.1.1\/dns-query/);
  assert.match(
    surge,
    /DOMAIN-SET,https:.*surge-rules.*gfw.txt,G-daily Daily,update-interval=86400/,
  );
  const box = JSON.parse(renderSubscription("sing-box", nodes, plan, {}, opts));
  assert.equal(box.dns.servers[0].type, "https");
  assert.equal(box.route.rule_set[0].update_interval, "24h");
  assert.deepEqual(box.route.rules[3].rule_set, ["gfwlist"]);
  for (const t of ["clash-meta", "surge", "sing-box"] as const) {
    const preview = renderRedactedSubscription(t, nodes, plan, {}, opts);
    assert.doesNotMatch(preview, /n\.example\.org|10\.2\.3\.4|2001:db8/);
    assert.match(preview, /redacted\.invalid/);
  }
  assert.equal(
    parse(renderSubscription("clash-meta", nodes, plan)).dns,
    undefined,
  );
  assert.match(
    renderSubscription("surge", nodes, plan, {}, { dns: "system" }),
    /dns-server = system/,
  );
  const local = JSON.parse(
    renderSubscription("sing-box", nodes, plan, {}, { dns: "192.168.1.1" }),
  );
  assert.equal(local.dns.servers[0].server, "192.168.1.1");
});
