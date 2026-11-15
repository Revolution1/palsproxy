import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
  effectiveH2Hosts,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import { renderMihomo, renderRedactedMihomo } from "../src/render.ts";
import { renderSingBox, renderRedactedSingBox } from "../src/sing-box.ts";
const hosts = ["one.example.invalid", "two.example.invalid"];
for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(
    protocol +
      " H2 hosts remain complete across input, URI/Clash and target output",
    () => {
      const password =
        protocol === "trojan"
          ? "test-password"
          : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const node = manualNodeSchema.parse({
        name: "Hosts",
        ...(protocol === "vless" ? {udp:false} : {}),
        protocol,
        server: "node.example.invalid",
        port: 443,
        password,
        sni: "node.example.invalid",
        network: "h2",
        h2_path: "/proxy",
        h2_hosts: hosts,
      });
      assert(
        node.protocol === "trojan" ||
          node.protocol === "vmess" ||
          node.protocol === "vless",
      );
      const entry = {
        source_id: crypto.randomUUID(),
        node_id: crypto.randomUUID(),
        node,
      };
      assert.deepEqual(effectiveH2Hosts(node), hosts);
      const out = JSON.parse(renderSingBox([entry])).outbounds.find(
        (v: { type: string }) => v.type === protocol,
      );
      assert.deepEqual(out.transport.host, hosts);
      if (protocol !== "trojan") {
        const proxy = parse(renderMihomo([entry])).proxies[0];
        assert.deepEqual(proxy["h2-opts"].host, hosts);
        const imported = parseSubscription(stringify({ proxies: [proxy] }))
          .nodes[0];
        assert.deepEqual({ ...imported, name: node.name }, node);
        assert(!renderRedactedMihomo([entry]).includes(hosts[0]));
        assert(!renderRedactedMihomo([entry]).includes(hosts[1]));
      }
      assert(!renderRedactedSingBox([entry]).includes(hosts[0]));
      assert(!renderRedactedSingBox([entry]).includes(hosts[1]));
      const wire = {
        v: "2",
        add: "node.example.invalid",
        port: "443",
        id: password,
        net: "h2",
        type: "http",
        path: "/proxy",
        host: hosts.join(","),
        tls: "tls",
      };
      const uri =
        protocol === "vmess"
          ? "vmess://" + btoa(JSON.stringify({ ...wire, type: "h2" }))
          : `${protocol}://${password}@node.example.invalid:443?security=tls&type=h2&path=%2Fproxy&host=${encodeURIComponent(hosts.join(","))}`;
      const imported = parseSubscription(uri).nodes[0];
      assert("h2_hosts" in imported);
      assert.deepEqual(imported.h2_hosts, hosts);
      const settings = {
        protocol,
        listen: "127.0.0.1",
        port: 8443,
        server: "node.example.invalid",
        server_port: 443,
        server_name: "node.example.invalid",
        certificate_ref: "main",
        network: "h2",
        h2_hosts: hosts,
      };
      assert(managedNodeSettingsSchema.safeParse(settings).success);
      for (const extra of [
        { h2_host: "" },
        { h2_host: "legacy.invalid" },
        { h2_hosts: [] },
        { h2_hosts: null },
        { h2_hosts: [""] },
        { h2_hosts: ["same.invalid", "SAME.invalid"] },
        { h2_hosts: ["one.invalid,two.invalid"] },
        { h2_hosts: Array.from({ length: 17 }, (_, i) => `host${i}.invalid`) },
        { h2_hosts: ["invalid\r\nhost"] },
        { network: "tcp" },
      ]) {
        assert(!manualNodeSchema.safeParse({ ...node, ...extra }).success);
        assert(
          !managedNodeSettingsSchema.safeParse({ ...settings, ...extra })
            .success,
        );
      }
      const { h2_hosts, ...legacy } = node;
      const single = manualNodeSchema.parse({ ...legacy, h2_host: hosts[0] });
      assert(
        single.protocol === "trojan" ||
          single.protocol === "vmess" ||
          single.protocol === "vless",
      );
      assert.deepEqual(effectiveH2Hosts(single), [hosts[0]]);
      for (const other of [
        "shadowsocks",
        "mieru",
        "naive",
        "anytls",
        "hysteria",
        "hysteria2",
        "tuic",
        "http",
        "socks",
      ])
        assert(
          !managedNodeSettingsSchema.safeParse({ ...settings, protocol: other })
            .success,
        );
    },
  );
