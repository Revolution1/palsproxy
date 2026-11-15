import test from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { parse } from "yaml";
import { circleFixture } from "./fixtures/circle.ts";
import { unseal } from "../src/crypto/secrets.ts";
import {
  privateNodeConfigSchema,
  parseVlessDotConfig,
} from "@palsproxy/contracts";
import { projectManagedNode } from "../../../packages/subscriptions/src/managed.ts";
import {
  renderMihomo,
  renderRedactedMihomo,
} from "../../../packages/subscriptions/src/render.ts";
import { renderSingBox } from "../../../packages/subscriptions/src/sing-box.ts";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

test("Worker VLESS encryption keeps server keys private and preserves or rotates the complete authentication chain", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const machine = await (
    await f.request("/machines", "alice", "POST", {
      name: "Encrypted VLESS lifecycle",
    })
  ).json();
  await f.db
    .prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?")
    .bind(machine.id)
    .run();
  const base = {
    protocol: "vless",
    listen: "127.0.0.1",
    port: 8443,
    server: "node.example.invalid",
    server_port: 443,
    security: "none",
  };
  const encryption = {
    authentications: ["x25519", "mlkem768"],
    mode: "native",
    rtt: "0rtt",
    reuse_seconds: 600,
  };
  const response = await f.request(
    `/machines/${machine.id}/nodes`,
    "alice",
    "POST",
    { name: "Encrypted VLESS", settings: { ...base, encryption } },
    { "If-Match": '"1"' },
  );
  assert.equal(response.status, 201, await response.clone().text());
  const created = await response.json();
  const read = async () => {
    const row = await f.db
      .prepare(
        "SELECT revision,config_ciphertext FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1",
      )
      .bind(created.node_id)
      .first<{ revision: number; config_ciphertext: string }>();
    return privateNodeConfigSchema.parse(
      JSON.parse(
        await unseal(
          f.env.DATA_ENCRYPTION_KEY,
          row!.config_ciphertext,
          `node:${created.node_id}:${row!.revision}`,
        ),
      ),
    );
  };
  const update = async (settings: unknown) => {
    const detail = await (
      await f.request(
        `/machines/${machine.id}/nodes/${created.node_id}`,
        "alice",
      )
    ).json();
    const r = await f.request(
      `/machines/${machine.id}/nodes/${created.node_id}`,
      "alice",
      "PUT",
      {
        name: "Encrypted VLESS",
        node_revision: detail.node.revision,
        settings,
      },
      { "If-Match": `"${detail.machine_revision}"` },
    );
    assert.equal(r.status, 200, await r.clone().text());
    return read();
  };
  const first = await read(),
    s = parseVlessDotConfig(first.vless_decryption!, true)!,
    c = parseVlessDotConfig(first.vless_encryption!)!;
  assert.deepEqual(
    s.keys.map((k) => k.length),
    [32, 64],
  );
  assert.deepEqual(
    c.keys.map((k) => k.length),
    [32, 1184],
  );
  const x = Buffer.from(c.keys[0]!).toString("base64url");
  const derived = createPublicKey(
    createPrivateKey({
      format: "jwk",
      key: {
        kty: "OKP",
        crv: "X25519",
        d: Buffer.from(s.keys[0]!).toString("base64url"),
        x,
      },
    }),
  ).export({ format: "jwk" });
  assert.equal(derived.x, x);
  assert.deepEqual(ml_kem768.keygen(s.keys[1]!).publicKey, c.keys[1]);
  for (const output of [
    created,
    await (
      await f.request(
        `/machines/${machine.id}/nodes/${created.node_id}`,
        "alice",
      )
    ).json(),
  ]) {
    assert(!JSON.stringify(output).includes(first.vless_decryption!));
    for (const key of s.keys)
      assert(
        !JSON.stringify(output).includes(
          Buffer.from(key).toString("base64url"),
        ),
      );
  }
  const node = projectManagedNode(
    {
      source_id: machine.id,
      node_id: created.node_id,
      machine_id: machine.id,
      revision: first.revision,
      name: "Encrypted",
      config: first,
    },
    f.ids.alice,
  );
  assert(node);
  assert.equal(
    parse(renderMihomo([node])).proxies[0].encryption,
    first.vless_encryption,
  );
  assert.throws(() => renderSingBox([node]), {
    code: "sing_box_unsupported_encryption",
  });
  const safe = renderRedactedMihomo([node]);
  assert(!safe.includes(first.vless_encryption!));
  assert(!safe.includes(first.vless_decryption!));
  const changed = await update({
    ...base,
    encryption: {
      ...encryption,
      mode: "xorpub",
      rtt: "1rtt",
      reuse_seconds: 300,
      reuse_seconds_max: 900,
      client_padding: "100-35-80",
      server_padding: "100-35-40",
    },
  });
  assert.deepEqual(
    parseVlessDotConfig(changed.vless_decryption!, true)!.keys,
    s.keys,
  );
  assert.deepEqual(
    parseVlessDotConfig(changed.vless_encryption!)!.keys,
    c.keys,
  );
  assert.equal(changed.members[0].password, first.members[0].password);
  const reality = await update({
    ...base,
    security: "reality",
    server_name: "target.example.invalid",
    reality_target: "target.example.invalid:443",
    encryption,
  });
  assert(reality.reality_private_key && reality.reality_public_key);
  assert.deepEqual(
    parseVlessDotConfig(reality.vless_decryption!, true)!.keys,
    s.keys,
  );
  const reordered = await update({
    ...base,
    encryption: { ...encryption, authentications: ["mlkem768", "x25519"] },
  });
  assert.deepEqual(
    parseVlessDotConfig(reordered.vless_decryption!, true)!.keys.map(
      (k) => k.length,
    ),
    [64, 32],
  );
  assert.notEqual(
    Buffer.from(
      parseVlessDotConfig(reordered.vless_decryption!, true)!.keys[1]!,
    ).toString("hex"),
    Buffer.from(s.keys[0]!).toString("hex"),
  );
  const off = await update(base);
  assert.equal(off.vless_decryption, undefined);
  assert.equal(off.vless_encryption, undefined);
  const restored = await update({ ...base, encryption });
  assert.notEqual(restored.vless_decryption, first.vless_decryption);
  assert.equal(restored.members[0].password, first.members[0].password);
  assert.equal(
    (await f.request(`/machines/${machine.id}/nodes/${created.node_id}`, "bob"))
      .status,
    404,
  );
});

test("source persistence rejects low-order X25519 and malformed ML-KEM public keys without saving a source", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  const base = {
    name: "Bad public key",
    protocol: "vless",
    server: "node.example.invalid",
    port: 443,
    password: crypto.randomUUID(),
    security: "none",
  };
  for (const bytes of [Buffer.alloc(32), Buffer.alloc(1184, 255)]) {
    const r = await f.request("/sources", "alice", "POST", {
      name: "Rejected encryption",
      kind: "manual",
      sharing: { visibility: "private", groups: [], excluded_member_ids: [] },
      nodes: [
        {
          ...base,
          encryption:
            "mlkem768x25519plus.native.0rtt." + bytes.toString("base64url"),
        },
      ],
    });
    assert.equal(r.status, 400);
    assert(
      !JSON.stringify(await r.json()).includes(bytes.toString("base64url")),
    );
  }
  const sources = await (await f.request("/sources?view=mine", "alice")).json();
  assert(
    !sources.items.some(
      (s: { name: string }) => s.name === "Rejected encryption",
    ),
  );
});
