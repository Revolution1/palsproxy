import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "yaml";
import {
  dnsProfileSchema,
  recommendedDns,
  type DnsProfile,
} from "@palsproxy/contracts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";
import { compileTemplate } from "../src/template.ts";
import {
  parseSubscriptionYaml,
  formatSubscriptionYaml,
  parseDnsYaml,
  dnsYaml,
} from "../src/subscription-yaml.ts";

const source_id = crypto.randomUUID();
const nodes = [
  {
    source_id,
    node_id: crypto.randomUUID(),
    node: {
      protocol: "http" as const,
      name: "N",
      server: "node.example.org",
      port: 1080,
      tls: false,
      udp: false as const,
      username: "",
      password: "",
    },
  },
];
const group = {
  id: "daily",
  name: "日常出口",
  type: "select" as const,
  members: [{ kind: "nodes" as const }],
};
const draft = {
  groups: [group],
  rules: [
    { type: "MATCH" as const, policy: { kind: "group" as const, id: "daily" } },
  ],
};
const { plan } = compileTemplate(nodes, { schema_version: 1, ...draft });
const dns: DnsProfile = {
  mode: "fake-ip",
  servers: {
    main: { nameservers: ["https://dns.example.org/dns-query"], via: "daily" },
    local: { nameservers: ["system"] },
  },
  default: "main",
  bootstrap: ["1.1.1.1"],
  "proxy-server": "local",
  rules: [
    { "domain-suffix": "lan", server: "local", "fake-ip": false },
    { "rule-set": "gfwlist", server: "main" },
  ],
};
test("DNS-only and full subscription YAML round-trip the same profile and reject unsafe or ambiguous settings", () => {
  const doc = {
    inputs: [{ source_id, selector: { mode: "all" as const }, required: true }],
    plan: draft,
    dns,
  };
  assert.deepEqual(parseSubscriptionYaml(formatSubscriptionYaml(doc), true), {
    draft: doc,
  });
  assert.deepEqual(parseDnsYaml(dnsYaml(dns)), { dns });
  assert.ok("error" in parseDnsYaml("dns: &a system"));
  for (const change of [
    { "proxy-server": "main" },
    { bootstrap: undefined },
    { default: "missing" },
    { rules: [...dns.rules, dns.rules[0]] },
    { mode: "redir-host" },
  ]) {
    assert.ok(!dnsProfileSchema.safeParse({ ...dns, ...change }).success);
    assert.ok(
      "error" in parseDnsYaml(dnsYaml({ ...dns, ...change } as DnsProfile)),
    );
  }
  for (const value of [
    "https://foo:secret@host/path",
    "https://host/path?token=x",
    "https://host/path#RULES",
    "1.1.1.1\n[Rule]",
    "udp://127.0.0.1:65536",
    "http://insecure",
  ]) {
    assert.equal(
      dnsProfileSchema.safeParse({
        ...dns,
        servers: { ...dns.servers, main: { nameservers: [value] } },
      }).success,
      false,
    );
  }
});
test("Mihomo uses exported group names, filters and remote DNS sets even without a traffic RULE-SET", () => {
  const normal = parse(
    renderSubscription("clash-meta", nodes, plan, {}, { dns }),
  );
  const redacted = parse(
    renderRedactedSubscription("clash-meta", nodes, plan, {}, { dns }),
  );
  assert.deepEqual(normal.dns, redacted.dns);
  assert.deepEqual(normal.dns.nameserver, [
    "https://dns.example.org/dns-query#G-daily 日常出口",
  ]);
  assert.deepEqual(normal.dns["nameserver-policy"]["+.lan"], ["system"]);
  assert.deepEqual(normal.dns["fake-ip-filter"], ["+.lan"]);
  assert.deepEqual(normal.dns["proxy-server-nameserver"], ["system"]);
  assert.equal(normal["rule-providers"].gfwlist.interval, 86400);
  assert.throws(
    () =>
      renderSubscription(
        "clash-meta",
        nodes,
        plan,
        {},
        {
          dns: {
            ...dns,
            servers: {
              ...dns.servers,
              main: { ...dns.servers.main, via: "missing" },
            },
          },
        },
      ),
    { code: "dns_group" },
  );
});
test("scope export to supported DNS options and preserve proxy bootstrap and host suffixes", () => {
  for (const target of ["surge", "sing-box"] as const)
    assert.throws(() => renderSubscription(target, nodes, plan, {}, { dns }), {
      code: "dns_fake_target",
    });
  const rules = [{ "domain-suffix": "lan", server: "local" }];
  const box = JSON.parse(
    renderSubscription(
      "sing-box",
      nodes,
      plan,
      {},
      { dns: { ...dns, mode: "redir-host", rules } },
    ),
  );
  assert.equal(box.dns.servers[0].detour, "G-daily 日常出口");
  assert.equal(box.dns.servers[0].domain_resolver, "bootstrap");
  assert.equal(box.route.default_domain_resolver, "dns-local");
  assert.deepEqual(box.dns.rules[0].domain_suffix, ["lan"]);
  const surge = renderSubscription(
    "surge",
    nodes,
    plan,
    {},
    {
      dns: {
        mode: "redir-host",
        rules,
        default: "main",
        servers: {
          main: { nameservers: ["1.1.1.1"] },
          local: dns.servers.local,
        },
      },
    },
  );
  assert.match(surge, /\[Host\]\nlan = server:system\n\*\.lan = server:system/);
});

test("recommended DNS is portable and custom profiles stay strict", () => {
  const opts = { dns: "recommended" };
  const doc = {
    inputs: [{ source_id, selector: { mode: "all" as const }, required: true }],
    plan: draft,
    ...opts,
  };
  assert.deepEqual(parseSubscriptionYaml(formatSubscriptionYaml(doc), true), {
    draft: doc,
  });
  for (const target of ["clash-meta", "sing-box", "surge"] as const) {
    dnsProfileSchema.parse(recommendedDns(target));
  }
  const m = parse(renderSubscription("clash-meta", nodes, plan, {}, opts));
  assert.equal(m.dns["enhanced-mode"], "fake-ip");
  assert.deepEqual(
    m.dns["proxy-server-nameserver"],
    m.dns["direct-nameserver"],
  );
  assert.ok(
    m.dns["proxy-server-nameserver"].every((n: string) => !n.includes("#")),
  );
  assert.deepEqual(m.dns["default-nameserver"], ["223.5.5.5", "119.29.29.29"]);
  assert.deepEqual(m.dns.nameserver, [
    "https://1.1.1.1/dns-query#RULES",
    "https://8.8.8.8/dns-query#RULES",
  ]);
  assert.deepEqual(
    m.dns["nameserver-policy"]["+.cn"],
    m.dns["direct-nameserver"],
  );
  assert.deepEqual(m.dns["nameserver-policy"]["+.lan"], ["system"]);
  assert.ok(m.dns["fake-ip-filter"].includes("+.home.arpa"));
  const box = JSON.parse(renderSubscription("sing-box", nodes, plan, {}, opts));
  assert.equal(box.dns.servers[0].type, "https");
  assert.equal(box.dns.rules[0].server, "dns-local");
  const surge = renderSubscription("surge", nodes, plan, {}, opts);
  assert.match(
    surge,
    /encrypted-dns-server = https:\/\/223\.5\.5\.5\/dns-query/,
  );
  assert.match(surge, /\*\.lan = server:system/);
  assert.equal(
    parse(renderSubscription("clash-meta", nodes, plan, {}, {})).dns,
    undefined,
  );
});
