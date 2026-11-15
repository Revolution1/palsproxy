import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
} from "@palsproxy/contracts";
import { renderMihomo, renderRedactedMihomo } from "../src/render.ts";
import { renderSingBox, renderRedactedSingBox } from "../src/sing-box.ts";
import { parseSubscription } from "../src/import.ts";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
for (const protocol of ["vmess", "vless"] as const)
  test(`${protocol} explicit plaintext keeps transport and payload cipher without TLS metadata`, () => {
    for (const network of [
      "tcp",
      "ws",
      "grpc",
      "httpupgrade",
      "h2",
      "xhttp",
    ] as const) {
      const n = manualNodeSchema.parse({
        name: "Plain",
        protocol,
        server: "node.example.invalid",
        port: 80,
        password: id,
        network,
        ...(protocol === "vmess"
          ? { tls: false, security: "chacha20-poly1305" }
          : { security: "none" }),
      });
      assert(n.protocol === "vmess" || n.protocol === "vless");
      const entry = {
        source_id: crypto.randomUUID(),
        node_id: crypto.randomUUID(),
        node: n,
      };
      for (const next of [
        { sni: "node.example.invalid" },
        { alpn: ["h2"] },
        { tls: null },
        ...(protocol === "vless"
          ? [
              { flow: "xtls-rprx-vision" },
              { reality_public_key: "A".repeat(43) },
            ]
          : []),
      ])
        assert(!manualNodeSchema.safeParse({ ...n, ...next }).success);
      if (network !== "xhttp" && network !== "h2") {
        const out = JSON.parse(renderSingBox([entry])).outbounds.find(
          (v: { type: string }) => v.type === protocol,
        );
        assert.equal(out.tls, undefined);
        const redacted = JSON.parse(
          renderRedactedSingBox([entry]),
        ).outbounds.find((v: { type: string }) => v.type === protocol);
        assert.equal(redacted.tls, undefined);
      }
      if (network === "h2")
        assert.throws(
          () => renderSingBox([entry]),
          /sing_box_unsupported_transport/,
        );
      if (network === "h2" && protocol === "vless") {assert.throws(()=>renderMihomo([entry]),/mihomo_h2_vless_unavailable/); continue;}
      if (network === "xhttp" && protocol === "vmess") continue;
      const proxy = parse(renderMihomo([entry])).proxies[0];
      assert.equal(proxy.tls, false);
      assert.equal(proxy.servername, undefined);
      assert.equal(proxy.alpn, undefined);
      assert.equal(proxy.uuid, id);
      assert.equal(parse(renderRedactedMihomo([entry])).proxies[0].tls, false);
      const imported = parseSubscription(stringify({ proxies: [proxy] }))
        .nodes[0];
      assert.equal(imported.protocol, protocol);
      assert(imported.protocol === "vmess" || imported.protocol === "vless");
      assert.equal(imported.sni, undefined);
      assert.deepEqual(
        { ...imported, name: n.name, network: imported.network ?? "tcp" },
        n.network === "tcp"
          ? n
          : {
              ...n,
              ...(network === "ws"
                ? { ws_path: "/" }
                : network === "grpc"
                  ? { grpc_service_name: "GunService" }
                  : network === "httpupgrade"
                    ? { httpupgrade_path: "/" }
                    : network === "h2"
                      ? { h2_path: "/" }
                      : {
                          xhttp_path: "/",
                          xhttp_host: "",
                          xhttp_mode: "auto",
                        }),
            },
      );
    }
    const withQuery = manualNodeSchema.parse({
      name: "Query",
      protocol,
      server: "node.example.invalid",
      port: 80,
      password: id,
      network: "ws",
      ws_path: "/proxy?token=preserve",
      ...(protocol === "vmess" ? { tls: false } : { security: "none" }),
    });
    const queryEntry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node: withQuery,
    };
    assert.equal(
      parse(renderMihomo([queryEntry])).proxies[0]["ws-opts"].path,
      "/proxy?token=preserve",
    );
    assert.throws(
      () => renderSingBox([queryEntry]),
      /sing_box_unsupported_transport/,
    );
    const settings = {
      protocol,
      listen: "127.0.0.1",
      port: 80,
      server: "node.example.invalid",
      server_port: 80,
      security: "none",
    };
    assert(managedNodeSettingsSchema.safeParse(settings).success);
    for (const extra of [
      { server_name: "node.example.invalid" },
      { certificate_ref: "main" },
      { security: null },
      ...(protocol === "vless"
        ? [
            { flow: "xtls-rprx-vision" },
            { reality_target: "example.invalid:443" },
          ]
        : []),
    ])
      assert(
        !managedNodeSettingsSchema.safeParse({ ...settings, ...extra }).success,
      );
  });
test("standard no-TLS URI conventions preserve security; contradictory TLS metadata is rejected", () => {
  const vmess = {
    v: "2",
    add: "node.example.invalid",
    port: "80",
    id,
    aid: "0",
    net: "ws",
    type: "none",
    path: "/proxy",
  };
  for (const tls of [undefined, "", "none"]) {
    const n = parseSubscription(
      "vmess://" + btoa(JSON.stringify({ ...vmess, tls })),
    ).nodes[0];
    assert(n.protocol === "vmess");
    assert.equal(n.tls, false);
    assert.equal(n.ws_path, "/proxy");
    assert.equal(n.sni, undefined);
    assert.throws(() =>
      parseSubscription(
        "vmess://" +
          btoa(JSON.stringify({ ...vmess, tls, sni: "contradiction.invalid" })),
      ),
    );
  }
  for (const suffix of ["", "&security=none"]) {
    const uri = `vless://${id}@node.example.invalid:80?encryption=none&type=ws&path=%2Fproxy${suffix}`;
    const n = parseSubscription(uri).nodes[0];
    assert(n.protocol === "vless");
    assert.equal(n.security, "none");
    assert.equal(n.sni, undefined);
    for (const extra of [
      "&sni=contradiction.invalid",
      "&flow=xtls-rprx-vision",
      "&alpn=h2",
    ])
      assert.throws(() => parseSubscription(uri + extra));
  }
});
