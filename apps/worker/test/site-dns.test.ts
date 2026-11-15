import test from "node:test";
import assert from "node:assert/strict";
import {
  siteDNSConfig,
  allocateSiteDNS,
  siteDNSAddresses,
  applySiteDNSName,
} from "../src/domain/site-dns.ts";
const id = "afc8a08a-3765-4ca6-8f54-924e037a7ab4";
test("site DNS requires explicit complete configuration and reserves independent random names", () => {
  assert.equal(siteDNSConfig({}), null);
  assert.throws(() => siteDNSConfig({ SITE_DNS_ENABLED: "true" }));
  const env = {
    SITE_DNS_ENABLED: "true",
    SITE_DNS_INSTANCE_ID: id,
    SITE_DNS_ZONE_ID: "a".repeat(32),
    SITE_DNS_ZONE_NAME: "example.com",
    SITE_DNS_TEMPLATE: "*.nodes.example.com",
    SITE_DNS_TOKEN: "synthetic",
  };
  const config = siteDNSConfig(env)!;
  assert.equal(Object.hasOwn(config, "token"), false);
  const first = allocateSiteDNS(config, id),
    second = allocateSiteDNS(config, id);
  assert.notEqual(first.name, second.name);
  assert.notEqual(first.binding, second.binding);
  assert.match(first.name, /^[a-f0-9]{20}\.nodes\.example\.com$/);
  assert.throws(() =>
    siteDNSConfig({ ...env, SITE_DNS_TEMPLATE: "*.evil-example.com" }),
  );
  for (const template of [
    "nodes.example.com",
    "foo.*.example.com",
    "*.*.example.com",
  ])
    assert.throws(() => siteDNSConfig({ ...env, SITE_DNS_TEMPLATE: template }));
  assert.throws(() => allocateSiteDNS(config, "invalid"));
});

test("automatic DNS targets only explicitly supplied public literals", () => {
  assert.deepEqual(siteDNSAddresses("8.8.8.8"), {
    ipv4: ["8.8.8.8"],
    ipv6: [],
  });
  assert.deepEqual(siteDNSAddresses("2606:4700:4700::1111"), {
    ipv4: [],
    ipv6: ["2606:4700:4700::1111"],
  });
  for (const value of [
    "localhost",
    "node.example.com",
    "127.0.0.1",
    "10.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "198.18.0.1",
  ])
    assert.deepEqual(siteDNSAddresses(value), { ipv4: [], ipv6: [] });
});

test("assigned domain binds Trojan TLS identity but preserves Reality handshake", () => {
  const base = {
    protocol: "trojan" as const,
    listen: "0.0.0.0",
    port: 443,
    server: "8.8.8.8",
    server_port: 443,
    server_name: "old.example.com",
    certificate_ref: "main",
  };
  const tls = applySiteDNSName(base, "node.example.com");
  assert.equal(tls.server, "node.example.com");
  assert.equal("server_name" in tls && tls.server_name, "node.example.com");
  assert.equal("certificate_ref" in tls && tls.certificate_ref, "main");
  const { certificate_ref, ...rest } = base;
  const reality = applySiteDNSName(
    {
      ...rest,
      security: "reality",
      reality_target: "example.com:443",
      reality_short_id: "abcd",
    },
    "node.example.com",
  );
  assert.equal(reality.server, "node.example.com");
  assert.equal(
    "server_name" in reality && reality.server_name,
    "old.example.com",
  );
});
