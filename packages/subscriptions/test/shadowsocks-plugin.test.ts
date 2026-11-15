import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  manualNodeSchema,
  manualNodeEditSchema,
  managedNodeSettingsSchema,
  sourceShadowsocksCipherSchema,
  shadowsocksKeySize,
} from "@palsproxy/contracts";
import { parseSubscription, SubscriptionParseError } from "../src/import.ts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";
import { parsePluginURI, singBoxPlugin } from "../src/shadowsocks-plugin.ts";

const variants = [
  "obfs-local;obfs=http;obfs-host=plugin.invalid",
  "obfs;mode=tls;host=plugin.invalid",
  "v2ray-plugin;mode=websocket;host=plugin.invalid;path=/friends;tls;mux",
  "v2ray-plugin;host=plugin.invalid;path=/friends\\;pool\\=yes;mux=0",
];
test("SS SIP003 plugins preserve typed options, escaped paths, ciphers and faithful redaction", () => {
  for (const options of variants)
    for (const cipher of sourceShadowsocksCipherSchema.options) {
      const password = shadowsocksKeySize(cipher)
        ? btoa("k".repeat(shadowsocksKeySize(cipher)))
        : "synthetic-secret";
      const uri = `ss://${btoa(cipher + ":" + password)}@upstream.invalid:443/?plugin=${encodeURIComponent(options)}#Friends`;
      const node = parseSubscription(uri).nodes[0];
      assert.equal(node.protocol, "ss");
      if (node.protocol !== "ss") throw Error();
      assert(node.plugin);
      assert.deepEqual(node.plugin, parsePluginURI(options).plugin);
      const item = {
          source_id: crypto.randomUUID(),
          node_id: crypto.randomUUID(),
          node,
        },
        text = renderSubscription("clash-meta", [item]);
      assert.deepEqual(
        { ...parseSubscription(text).nodes[0], name: node.name },
        node,
      );
      const output = JSON.parse(
        renderSubscription("sing-box", [item]),
      ).outbounds.find((o: any) => o.type === "shadowsocks");
      assert.deepEqual(
        { plugin: output.plugin, plugin_opts: output.plugin_opts },
        singBoxPlugin(node.plugin as Extract<typeof node.plugin,{type:"obfs"|"v2ray-plugin"}>, node.server),
      );
      const canonical = output.plugin + ";" + output.plugin_opts;
      assert.deepEqual(parsePluginURI(canonical).plugin, node.plugin);
      for (const target of ["clash-meta", "sing-box"] as const) {
        const preview = renderRedactedSubscription(target, [item]);
        for (const secret of [
          password,
          "plugin.invalid",
          "upstream.invalid",
          "/friends",
        ])
          assert(!preview.includes(secret));
        if (target === "clash-meta")
          assert.equal(parse(preview).proxies[0].plugin, node.plugin.type);
        else
          assert.equal(
            JSON.parse(preview).outbounds.find(
              (o: any) => o.type === "shadowsocks",
            ).plugin,
            output.plugin,
          );
      }
      if (node.plugin.type === "obfs" && node.cipher !== "2022-blake3-chacha20-poly1305") {
        const surge = renderSubscription("surge", [item]);
        assert(surge.includes(`obfs=${node.plugin.mode}`));
        assert(surge.includes("obfs-host=plugin.invalid"));
      } else assert.throws(() => renderSubscription("surge", [item]));
      const { password: _, ...edit } = node;
      assert(manualNodeEditSchema.safeParse(edit).success);
    }
});
test("SS plugin imports reject ambiguity, server-only flags and unknown or insecure options", () => {
  for (const options of [
    "unknown;a=b",
    "obfs;obfs=http;obfs=tls",
    "obfs;obfs=http;mode=tls",
    "obfs;obfs=quic",
    "v2ray-plugin;mode=quic",
    "v2ray-plugin;server",
    "v2ray-plugin;skip-cert-verify=true",
    "v2ray-plugin;tls=maybe",
    "v2ray-plugin;tls=false",
    "v2ray-plugin;path=/bad\\",
    "obfs;unknown=secret",
  ]) {
    const uri = `ss://${btoa("aes-128-gcm:secret")}@upstream.invalid:443?plugin=${encodeURIComponent(options)}`;
    assert.throws(
      () => parseSubscription(uri),
      (e: any) =>
        e instanceof SubscriptionParseError &&
        e.code === "source_unsupported_node",
    );
  }
  for (const plugin of [
    { plugin: "obfs", "plugin-opts": { mode: "http", type: "v2ray-plugin" } },
    { "plugin-opts": { mode: "http" } },
    {
      plugin: "v2ray-plugin",
      "plugin-opts": { headers: { Authorization: "secret" } },
    },
  ])
    assert.throws(() =>
      parseSubscription(
        JSON.stringify({
          proxies: [
            {
              name: "bad",
              type: "ss",
              server: "upstream.invalid",
              port: 443,
              cipher: "aes-128-gcm",
              password: "secret",
              ...plugin,
            },
          ],
        }),
      ),
    );
  const legacy = "ss://" + btoa("aes-128-gcm:secret@upstream.invalid:443") + "?plugin=" + encodeURIComponent("obfs;obfs=tls") + "#Legacy";
  const imported = parseSubscription(legacy).nodes[0];
  assert.equal(imported.protocol, "ss");if(imported.protocol!=="ss")throw Error();assert.equal(imported.plugin?.type,"obfs");
  const plain = {
    name: "Plain",
    protocol: "ss",
    server: "upstream.invalid",
    port: 443,
    cipher: "aes-128-gcm",
    password: "secret",
    udp: true,
  };
  assert.deepEqual(manualNodeSchema.parse(plain), plain);
  assert(
    !managedNodeSettingsSchema.safeParse({
      protocol: "shadowsocks",
      cipher: "aes-128-gcm",
      listen: "127.0.0.1",
      port: 443,
      server: "upstream.invalid",
      server_port: 443,
      plugin: { type: "obfs", mode: "http" },
    }).success,
  );
});
