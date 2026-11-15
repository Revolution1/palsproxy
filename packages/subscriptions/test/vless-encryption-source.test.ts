import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { parse } from "yaml";
import { parseSubscription } from "../src/import.ts";
import { renderMihomo, renderRedactedMihomo } from "../src/render.ts";
import { renderSingBox } from "../src/sing-box.ts";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
  parseVlessDotConfig,
  vlessEncryptionOptionsSchema,
} from "@palsproxy/contracts";

test("VLESS encrypted URI and Clash preserve the public authentication chain and reject sing-box explicitly", () => {
  const key = generateKeyPairSync("x25519").publicKey.export({
    format: "jwk",
  }).x!;
  for (const mode of ["native", "xorpub", "random"])
    for (const rtt of ["0rtt", "1rtt"]) {
      const encryption = `mlkem768x25519plus.${mode}.${rtt}.100-35-80.${key}.${key}`;
      const url = `vless://${crypto.randomUUID()}@node.example.invalid:443?security=tls&encryption=${encodeURIComponent(encryption)}#Encrypted`;
      const node = parseSubscription(url).nodes[0];
      assert.equal(node.protocol, "vless");
      assert.equal(node.encryption, encryption);
      const item = {
        source_id: crypto.randomUUID(),
        node_id: crypto.randomUUID(),
        node,
      };
      const yaml = renderMihomo([item]);
      assert.equal(parse(yaml).proxies[0].encryption, encryption);
      assert.equal(
        (parseSubscription(yaml).nodes[0] as typeof node).encryption,
        encryption,
      );
      assert.throws(() => renderSingBox([item]), {
        code: "sing_box_unsupported_encryption",
      });
      const safe = renderRedactedMihomo([item]);
      assert(!safe.includes(key));
      assert(!safe.includes(node.password));
      const redacted = parse(safe).proxies[0].encryption;
      const parsed = parseVlessDotConfig(redacted);
      assert(parsed);
      assert.equal(parsed.mode, mode);
      assert.equal(parsed.session, rtt);
      assert.equal(parsed.keys.length, 2);
    }
});

test("disabled VLESS encryption preserves old output and invalid or private descriptors are rejected", () => {
  const key = generateKeyPairSync("x25519").publicKey.export({
    format: "jwk",
  }).x!;
  const base = `vless://${crypto.randomUUID()}@node.example.invalid:443?security=tls`;
  for (const query of ["", "&encryption=none"]) {
    const node = parseSubscription(base + query).nodes[0];
    assert.equal(node.protocol, "vless");
    assert.equal(node.encryption, undefined);
    const item = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
    assert.equal(parse(renderMihomo([item])).proxies[0].encryption, undefined);
    assert.doesNotThrow(() => renderSingBox([item]));
  }
  for (const value of [
    `mlkem768x25519plus.native.600s.${key}`,
    `mlkem768x25519plus.native.0rtt.${key}=`,
    `mlkem768x25519plus.native.0rtt.${key}.100-35-80`,
    `mlkem768x25519plus.native.0rtt.100-34-35.${key}`,
    "unknown",
  ])
    assert.throws(() =>
      parseSubscription(base + "&encryption=" + encodeURIComponent(value)),
    );
  const node = parseSubscription(base).nodes[0];
  assert(!manualNodeSchema.safeParse({ ...node, encryption: null }).success);
});

test("VLESS encryption settings reject invalid ranges, padding, authentication chains and other protocols", () => {
  const base = {
    protocol: "vless",
    listen: "127.0.0.1",
    port: 443,
    server: "node.example.invalid",
    server_port: 443,
    security: "none",
  };
  assert(
    managedNodeSettingsSchema.safeParse({ ...base, encryption: {} }).success,
  );
  for (const encryption of [
    null,
    { authentications: [] },
    { authentications: ["unknown"] },
    { authentications: Array(9).fill("x25519") },
    { mode: "unknown" },
    { rtt: "600s" },
    { reuse_seconds: -1 },
    { reuse_seconds: 900, reuse_seconds_max: 600 },
    { client_padding: "100-35-65554" },
    { server_padding: "100-35-80.100-2-1" },
    { decryption: "private" },
  ])
    assert(
      !managedNodeSettingsSchema.safeParse({ ...base, encryption }).success,
    );
  assert(
    !managedNodeSettingsSchema.safeParse({
      ...base,
      protocol: "vmess",
      encryption: {},
    }).success,
  );
  assert.deepEqual(vlessEncryptionOptionsSchema.parse({}), {
    authentications: ["mlkem768"],
    mode: "native",
    rtt: "1rtt",
    reuse_seconds: 600,
  });
});
