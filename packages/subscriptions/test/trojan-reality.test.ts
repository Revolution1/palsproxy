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
const publicKey = Buffer.alloc(32, 23).toString("base64url");
const input = {
  name: "Trojan Reality",
  protocol: "trojan",
  server: "node.example.invalid",
  port: 443,
  password: "private-test-password",
  security: "reality",
  reality_public_key: publicKey,
  reality_short_id: "0123456789abcdef",
  client_fingerprint: "chrome",
  sni: "target.example.invalid",
  network: "tcp",
};
test("Trojan Reality projects the same client keys and fingerprints to both targets without leaking preview values", () => {
  const node = manualNodeSchema.parse(input),
    entry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
  const out = parse(renderMihomo([entry])).proxies[0];
  assert.equal(out.type, "trojan");
  assert.equal(out.password, input.password);
  assert.equal(out["reality-opts"]["public-key"], publicKey);
  assert.equal(out["reality-opts"]["short-id"], input.reality_short_id);
  assert.equal(out["client-fingerprint"], "chrome");
  assert.equal(out.sni, input.sni);
  const sb = JSON.parse(renderSingBox([entry])).outbounds.find(
    (v: { type: string }) => v.type === "trojan",
  );
  assert.equal(sb.tls.reality.public_key, publicKey);
  assert.equal(sb.tls.reality.short_id, input.reality_short_id);
  assert.equal(sb.tls.utls.fingerprint, "chrome");
  assert.equal(sb.tls.server_name, input.sni);
  for (const text of [
    renderRedactedMihomo([entry]),
    renderRedactedSingBox([entry]),
  ])
    for (const privateValue of [
      publicKey,
      input.password,
      input.reality_short_id,
      input.sni,
    ])
      assert(!text.includes(privateValue));
  for (const network of ["ws", "grpc", "httpupgrade", "xhttp", "h2"])
    assert.throws(() =>
      parseSubscription(stringify({ proxies: [{ ...out, network }] })),
    );
  const imported = parseSubscription(stringify({ proxies: [out] })).nodes[0];
  assert.deepEqual({ ...imported, name: node.name, network: "tcp" }, node);
  const uri = `trojan://${input.password}@node.example.invalid:443?security=reality&type=tcp&sni=${input.sni}&pbk=${publicKey}&sid=${input.reality_short_id}&fp=chrome`;
  const fromURI = parseSubscription(uri).nodes[0];
  assert.deepEqual({ ...fromURI, name: node.name, network: "tcp" }, node);
  for (const extra of [
    "&pbk=" + publicKey,
    "&type=ws",
    "&flow=xtls-rprx-vision",
    "&allowInsecure=1",
    "&fp=invalid",
  ])
    assert.throws(() => parseSubscription(uri + extra));
  assert.throws(() =>
    parseSubscription(uri.replace("security=reality", "security=tls")),
  );
});
test("Trojan Reality admission keeps TLS defaults and rejects certificate/transport and cross-protocol fields", () => {
  const settings = {
    protocol: "trojan",
    security: "reality",
    listen: "127.0.0.1",
    port: 8443,
    server: "node.example.invalid",
    server_port: 443,
    server_name: input.sni,
    reality_target: "target.example.invalid:443",
    reality_short_id: input.reality_short_id,
  };
  assert(managedNodeSettingsSchema.safeParse(settings).success);
  for (const extra of [
    { certificate_ref: "main" },
    { network: "ws" },
    { network: "grpc" },
    { ws_path: "/ignored" },
    { security: "none" },
    { flow: "xtls-rprx-vision" },
    { reality_target: null },
    { security: "tls" },
  ])
    assert(
      !managedNodeSettingsSchema.safeParse({ ...settings, ...extra }).success,
    );
  for (const extra of [
    { security: "none" },
    { security: "tls" },
    { network: "ws" },
    { network: "h2" },
    { reality_public_key: undefined },
    { reality_private_key: "private" },
    { reality_short_id: null },
  ])
    assert(!manualNodeSchema.safeParse({ ...input, ...extra }).success);
  const {
    security,
    reality_public_key,
    reality_short_id,
    client_fingerprint,
    ...tls
  } = input;
  assert(manualNodeSchema.safeParse(tls).success);
  for (const protocol of [
    "vmess",
    "shadowsocks",
    "anytls",
    "hysteria2",
    "tuic",
    "naive",
    "mieru",
    "http",
    "socks",
  ])
    assert(
      !managedNodeSettingsSchema.safeParse({ ...settings, protocol }).success,
    );
  assert.throws(() =>
    parseSubscription(
      stringify({
        proxies: [
          {
            name: "SS",
            type: "ss",
            server: "example.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "ss-password",
            "reality-opts": { "public-key": publicKey },
          },
        ],
      }),
    ),
  );
});
