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
import { parse, stringify } from "yaml";
import { renderSurge } from "../src/surge.ts";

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

test("DNS-based ECH preserves the lookup name independently from TLS SNI", () => {
  const proxy = {
    name: "ECH DNS",
    type: "trojan",
    server: "host.example.test",
    port: 443,
    password: "test-password",
    sni: "tls.example.test",
  };
  for (const name of [undefined, "lookup.example.test"]) {
    const ech = {
      enable: true,
      ...(name ? { "query-server-name": name } : {}),
    };
    const node = parseSubscription(
      stringify({ proxies: [{ ...proxy, "ech-opts": ech }] }),
    ).nodes[0]!;
    assert.equal(node.protocol, "trojan");
    assert.equal(node.sni, proxy.sni);
    assert.deepEqual(node.ech_dns, name ? { query_server_name: name } : {});
    const input = [
      { source_id: crypto.randomUUID(), node_id: crypto.randomUUID(), node },
    ];
    assert.deepEqual(parse(renderMihomo(input)).proxies[0]["ech-opts"], ech);
    const expectedDNS = name ? { query_server_name: name } : {};
    assert.deepEqual(
      JSON.parse(renderSingBox(input)).outbounds.find(
        (outbound: { type: string }) => outbound.type === "trojan",
      ).tls.ech,
      { enabled: true, ...expectedDNS },
    );
    assert.throws(() => renderSurge(input), {
      code: "surge_unsupported_transport",
    });
    const preview = parse(renderRedactedMihomo(input)).proxies[0]["ech-opts"];
    assert.deepEqual(preview, {
      enable: true,
      ...(name ? { "query-server-name": "redacted.invalid" } : {}),
    });
    assert(
      !manualNodeSchema.safeParse({ ...node, ech_config_list: config }).success,
    );
  }
  const withStatic = parseSubscription(
    stringify({
      proxies: [
        {
          ...proxy,
          "ech-opts": {
            enable: true,
            config,
            "query-server-name": "unused.example.test",
          },
        },
      ],
    }),
  ).nodes[0]!;
  assert.equal(withStatic.protocol, "trojan");
  assert.equal(withStatic.ech_config_list, config);
  assert.equal(withStatic.ech_dns, undefined);
  assert.throws(() =>
    parseSubscription(
      stringify({
        proxies: [
          {
            ...proxy,
            "ech-opts": {
              enable: true,
              "query-server-name": "https://name.example.test",
            },
          },
        ],
      }),
    ),
  );
});
