import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parse } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
  multiplexOptionsSchema,
} from "@palsproxy/contracts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";
import { parseSubscription } from "../src/import.ts";

test("multiplex preserves three protocols, formats, padding and bandwidth through output, import and redaction", () => {
  for (const protocol of ["trojan", "vmess", "vless"] as const)
    for (const format of ["yamux", "smux", "h2mux"] as const) {
      const multiplex = {
        protocol: format,
        max_connections: 2,
        padding: true,
        brutal: { up_mbps: 10, down_mbps: 20 },
      };
      const node = manualNodeSchema.parse({
        name: "Multiplex node",
        protocol,
        server: "multiplex.invalid",
        port: 443,
        password: protocol === "trojan" ? "private-mux-secret" : randomUUID(),
        sni: "multiplex.invalid",
        multiplex,
      });
      const input = [{ source_id: randomUUID(), node_id: randomUUID(), node }];
      const text = renderSubscription("clash-meta", input),
        mihomo = parse(text).proxies[0];
      assert.deepEqual(mihomo.smux, {
        enabled: true,
        protocol: format,
        "max-connections": 2,
        padding: true,
        "brutal-opts": { enabled: true, up: 10, down: 20 },
      });
      const imported = parseSubscription(text, "clash").nodes[0]!;
      assert("multiplex" in imported);
      assert.deepEqual(imported.multiplex, multiplex);
      const sing = JSON.parse(
        renderSubscription("sing-box", input),
      ).outbounds.find((n: any) => n.type === protocol);
      assert.deepEqual(sing.multiplex, {
        enabled: true,
        ...multiplex,
        brutal: { enabled: true, ...multiplex.brutal },
      });
      for (const target of ["sing-box", "clash-meta"] as const) {
        const preview = renderRedactedSubscription(target, input);
        assert(!preview.includes("multiplex.invalid"));
        assert(!preview.includes(node.password));
        assert(preview.includes(format));
      }
      assert.throws(() => renderSubscription("surge", input));
    }
});

test("multiplex contracts reject invalid limits and unsupported protocols without inventing defaults", () => {
  for (const value of [
    null,
    { protocol: "unknown" },
    { padding: null },
    { max_connections: 0 },
    { max_connections: 33 },
    { brutal: { up_mbps: 0, down_mbps: 1 } },
    { brutal: { up_mbps: 1, down_mbps: 2, enabled: false } },
  ])
    assert(!multiplexOptionsSchema.safeParse(value).success);
  assert.deepEqual(multiplexOptionsSchema.parse({}), {
    protocol: "yamux",
    padding: false,
  });
  const common = {
    listen: "127.0.0.1",
    port: 443,
    server: "node.invalid",
    server_port: 443,
  };
  assert(
    !managedNodeSettingsSchema.safeParse({
      ...common,
      protocol: "shadowsocks",
      cipher: "aes-128-gcm",
      multiplex: {},
    }).success,
  );
  assert(
    !manualNodeSchema.safeParse({
      name: "SS",
      protocol: "ss",
      server: "node.invalid",
      port: 443,
      password: "secret",
      cipher: "aes-128-gcm",
      multiplex: {},
    }).success,
  );
  assert.throws(() =>
    parseSubscription(
      "proxies:\n - {name: mux, type: trojan, server: node.invalid, port: 443, password: secret, smux: {enabled: true, padding: true, unknown: true}}",
      "clash",
    ),
  );
});
