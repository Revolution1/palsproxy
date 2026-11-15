import test from "node:test";
import assert from "node:assert/strict";
import {
  createECHConfigList,
  manualNodeSchema,
  parseECHConfigList,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import { renderMihomo, renderRedactedMihomo } from "../src/render.ts";
import { renderSingBox } from "../src/sing-box.ts";
import { parse } from "yaml";

const config = createECHConfigList(
  "public.example.test",
  new Uint8Array([9, ...new Array(31).fill(0)]),
);
test("ECH URI, VMess JSON and Clash imports retain explicit public configuration", () => {
  const id = crypto.randomUUID();
  for (const protocol of ["trojan", "vless", "vmess"]) {
    let uri: string;
    if (protocol === "vmess")
      uri =
        "vmess://" +
        btoa(
          JSON.stringify({
            v: "2",
            add: "node.example.test",
            port: "443",
            id,
            aid: 0,
            net: "tcp",
            tls: "tls",
            sni: "example.com",
            ech: config,
          }),
        );
    else {
      const url = new URL(
        protocol +
          "://" +
          (protocol === "vless" ? id : "secret") +
          "@node.example.test:443",
      );
      url.searchParams.set("security", "tls");
      url.searchParams.set("sni", "example.com");
      url.searchParams.set("ech", config);
      uri = url.href;
    }
    const imported = parseSubscription(uri, "uri").nodes;
    assert.equal(imported.length, 1);
    assert.equal(
      (imported[0] as { ech_config_list?: string }).ech_config_list,
      config,
    );
    const input = [
      {
        source_id: crypto.randomUUID(),
        node_id: crypto.randomUUID(),
        node: imported[0]!,
      },
    ];
    const yaml = renderMihomo(input);
    assert.equal(parse(yaml).proxies[0]["ech-opts"].config, config);
    assert.equal(
      (
        parseSubscription(yaml, "clash").nodes[0] as {
          ech_config_list?: string;
        }
      ).ech_config_list,
      config,
    );
    const preview = parse(renderRedactedMihomo(input)).proxies[0]["ech-opts"]
      .config;
    assert.notEqual(preview, config);
    assert.equal(parseECHConfigList(preview)?.publicName, "redacted.invalid");
    const outbound = JSON.parse(renderSingBox(input)).outbounds.find(
      (value: { type: string }) => value.type === protocol,
    );
    assert.equal(outbound.tls.min_version, "1.3");
    assert(outbound.tls.ech.enabled);
  }
});
test("ECH cannot be silently removed by invalid TLS modes or unsupported protocol imports", () => {
  const id = crypto.randomUUID();
  assert.throws(() =>
    parseSubscription(
      `vless://${id}@node.example.test:443?security=none&ech=${encodeURIComponent(config)}`,
      "uri",
    ),
  );
  assert.throws(() =>
    parseSubscription(
      "proxies:\n  - {name: SS, type: ss, server: node.example.test, port: 443, password: secret, cipher: aes-128-gcm, ech-opts: {enable: true, config: '" +
        config +
        "'}}",
      "clash",
    ),
  );
  assert(
    !manualNodeSchema.safeParse({
      protocol: "trojan",
      name: "x",
      server: "node.example.test",
      port: 443,
      password: "secret",
      sni: "example.com",
      alpn: [],
      udp: true,
      ech_config_list: config,
      ech_server_keys: "private-key",
    }).success,
  );
  assert.equal(parseECHConfigList(config + "\n"), null);
});
