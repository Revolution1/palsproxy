import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manualNodeSchema } from "@palsproxy/contracts";
import { renderSingBox, renderRedactedSingBox } from "../src/sing-box.ts";
import { builtinRecipe, recipeNodeRef } from "../src/recipe.ts";
import type { RenderNode } from "../src/render.ts";

const base = {
  name: "DIRECT",
  server: "edge.example.invalid",
  port: 443,
  password: "synthetic-secret",
  udp: true,
};
const secure = { sni: "tls.example.invalid", alpn: ["h2"] };
const uuid = "c8409717-7832-4a82-90ad-81965a147188";
const fixtures = [
  { ...base, protocol: "ss", cipher: "aes-128-gcm" },
  {
    ...base,
    protocol: "ss",
    cipher: "2022-blake3-aes-128-gcm",
    password: btoa("a".repeat(16)),
  },
  {
    ...base,
    protocol: "ss",
    cipher: "2022-blake3-aes-256-gcm",
    password: btoa("a".repeat(32)),
  },
  {
    ...base,
    protocol: "ss",
    cipher: "2022-blake3-chacha20-poly1305",
    password: btoa("a".repeat(32)),
  },
  {
    ...base,
    ...secure,
    protocol: "trojan",
    network: "ws",
    ws_path: "/socket",
    ws_host: "ws.example.invalid",
  },
  {
    ...base,
    ...secure,
    protocol: "vmess",
    password: uuid,
    network: "ws",
    ws_path: "/socket",
    ws_host: "ws.example.invalid",
  },
  {
    ...base,
    ...secure,
    protocol: "vless",
    password: uuid,
    flow: "xtls-rprx-vision",
    security: "reality",
    reality_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    reality_short_id: "abcd",
    client_fingerprint: "chrome",
  },
  {
    ...base,
    protocol: "http",
    username: "synthetic-user",
    tls: true,
    udp: false,
    sni: secure.sni,
  },
  { ...base, protocol: "socks", username: "synthetic-user", tls: false },
  { ...base, ...secure, protocol: "anytls" },
  {
    ...base,
    ...secure,
    protocol: "hysteria2",
    alpn: [],
    obfs_enabled: true,
    obfs_password: "obfs-secret",
    ports: "443,5000-5005",
    hop_interval: 5,
  },
  {
    ...base,
    ...secure,
    protocol: "hysteria",
    alpn: [],
    obfs_enabled: true,
    obfs_password: "obfs-secret",
    ports: "443,5000-5005",
    hop_interval: 1,
    up_mbps: 1.5,
    down_mbps: 20,
  },
  {
    ...base,
    ...secure,
    protocol: "tuic",
    alpn: [],
    uuid,
    congestion_control: "bbr",
  },
];
function entry(node: unknown = fixtures[0]): RenderNode {
  return {
    source_id: crypto.randomUUID(),
    node_id: crypto.randomUUID(),
    node: manualNodeSchema.parse(node),
  };
}
function output(input: RenderNode[], recipe?: unknown, settings?: unknown) {
  return JSON.parse(renderSingBox(input, recipe, settings));
}

test("sing-box explicit protocol mappings retain transport, TLS and account semantics", () => {
  const input = fixtures.map(entry);
  const c = output(input);
  const proxies = c.outbounds.filter((node: any) => node.server);
  assert.equal(proxies.length, fixtures.length);
  assert.deepEqual(
    proxies.map((node: any) => node.type),
    [
      "shadowsocks",
      "shadowsocks",
      "shadowsocks",
      "shadowsocks",
      "trojan",
      "vmess",
      "vless",
      "http",
      "socks",
      "anytls",
      "hysteria2",
      "hysteria",
      "tuic",
    ],
  );
  assert.equal(proxies[0].method, "aes-128-gcm");
  assert.equal(proxies[0].password, base.password);
  assert.deepEqual(proxies[4].transport, {
    type: "ws",
    path: "/socket",
    headers: { Host: "ws.example.invalid" },
  });
  assert.equal(proxies[5].uuid, uuid);
  assert.equal(proxies[5].password, undefined);
  assert.equal(proxies[6].tls.reality.short_id, "abcd");
  assert.equal(proxies[6].tls.utls.fingerprint, "chrome");
  assert.equal(proxies[7].tls.server_name, secure.sni);
  assert.equal(proxies[8].version, "5");
  assert.deepEqual(proxies[10].server_ports, ["443:443", "5000:5005"]);
  assert.equal(proxies[10].hop_interval, "5s");
  assert.deepEqual(proxies[10].obfs, {
    type: "salamander",
    password: "obfs-secret",
  });
  assert.equal(proxies[11].auth_str, base.password);
  assert.equal(proxies[11].up, "187500 Bps");
  assert.deepEqual(proxies[11].tls.alpn, ["hysteria"]);
  assert.equal(proxies[12].congestion_control, "bbr");
  assert.deepEqual(proxies[12].tls.alpn, ["h3"]);
  assert.equal(c.inbounds[0].listen, "127.0.0.1");
  assert.equal(c.route.final, c.outbounds[0].tag);
  assert.deepEqual(
    c.outbounds.find((g: {type:string}) => g.type === "urltest").outbounds,
    proxies.map((node: any) => node.tag),
  );
  for (const node of proxies) assert.notEqual(node.tls?.insecure, true);
});

test("sing-box preserves nested groups, rejection and ordered rules", () => {
  const input = [entry(), entry({ ...fixtures[0], name: "same" })];
  const plan = builtinRecipe(input);
  plan.groups.push({
    id: "nested",
    name: "DIRECT",
    type: "select",
    members: [
      { kind: "group", id: "default" },
      { kind: "builtin", name: "REJECT" },
      { kind: "builtin", name: "DIRECT" },
    ],
  });
  plan.rules = [
    {
      type: "DOMAIN",
      value: "ads.example.com",
      policy: { kind: "builtin", name: "REJECT" },
    },
    {
      type: "DOMAIN-SUFFIX",
      value: "example.com",
      policy: { kind: "node", ref: recipeNodeRef(input[1]) },
    },
    { type: "MATCH", policy: { kind: "group", id: "nested" } },
  ];
  const c = output(input, plan, {
    "mixed-port": 7891,
    "allow-lan": true,
    "log-level": "silent",
  });
  assert.deepEqual(c.route.rules[0], {
    domain: ["ads.example.com"],
    action: "reject",
  });
  assert.deepEqual(c.route.rules[1].domain_suffix, ["example.com"]);
  assert.equal(c.route.final, "G-nested DIRECT");
  assert.deepEqual(
    c.outbounds.find((node: any) => node.tag === "REJECT"),
    { type: "block", tag: "REJECT" },
  );
  assert.equal(c.inbounds[0].listen_port, 7891);
  assert.equal(c.inbounds[0].listen, "0.0.0.0");
  assert.deepEqual(c.log, { disabled: true });
  plan.rules = [{ type: "MATCH", policy: { kind: "builtin", name: "REJECT" } }];
  assert.equal(output(input, plan).route.final, "REJECT");
});

test("sing-box tags survive pruning/reordering, names cannot impersonate policies", () => {
  const a = entry(),
    b = entry();
  const tags = (input: RenderNode[]) =>
    output(input)
      .outbounds.filter((n: any) => n.server)
      .map((n: any) => n.tag);
  assert.equal(tags([a, b])[1], tags([b, a])[0]);
  assert.equal(tags([a, b])[1], tags([b])[0]);
  assert.notEqual(tags([a, b])[0], tags([a, b])[1]);
  assert.notEqual(tags([a])[0], "DIRECT");
  const label = "🇭🇰 香港专线 · Streaming / Gaming 03";
  const named = { ...a, node: { ...a.node, name: label } };
  assert.ok(tags([named])[0].startsWith(`N- ${label} `));
  const plan = builtinRecipe([a, b]);
  assert.throws(() => renderSingBox([a], plan), {
    code: "unknown_node_reference",
  });
  assert.throws(() => renderSingBox([a, a]), {
    code: "duplicate_node_reference",
  });
  plan.groups[0].members.push({ kind: "group", id: "default" });
  assert.throws(() => renderSingBox([a, b], plan), {
    code: "cyclic_group_reference",
  });
});

test("sing-box rejects unsupported mappings without dropping chosen nodes or disclosing secrets", () => {
  for (const node of [
    {
      ...base,
      protocol: "mieru",
      username: "synthetic-user",
      transport: "tcp",
    },
    { ...base, protocol: "socks", username: "synthetic-user", tls: true },
    { ...base, ...secure, protocol: "anytls", udp: false },
  ]) {
    assert.throws(
      () => renderSingBox([entry(), entry(node)]),
      (error) => {
        assert.match(
          (error as Error).message,
          /^sing_box_unsupported_(protocol|transport)$/,
        );
        assert.ok(!String(error).includes(base.password));
        return true;
      },
    );
  }
  assert.throws(() => renderSingBox([]), { code: "subscription_empty" });
  assert.throws(
    () => renderSingBox([entry()], undefined, { "allow-lan": "yes" }),
    { code: "invalid_recipe_settings" },
  );
});

test("sing-box redaction removes all connection secrets before serialization", () => {
  const input = fixtures.map(entry);
  const text = renderRedactedSingBox(input);
  for (const secret of [
    base.server,
    base.password,
    secure.sni,
    "synthetic-user",
    "obfs-secret",
    uuid,
    "ws.example.invalid",
    "5000:5005",
    btoa("a".repeat(16)),
    btoa("a".repeat(32)),
  ])
    assert.ok(!text.includes(secret), secret);
  assert.equal(
    JSON.parse(text).outbounds.filter((node: any) => node.server).length,
    input.length,
  );
  assert.equal(input[0].node.password, base.password);
});

test(
  "sing-box official client accepts generated protocol and selector configurations",
  { skip: !process.env.PALSPROXY_SING_BOX_BIN },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "palsproxy-sing-box-"));
    try {
      const input = fixtures.map(entry),
        plan = builtinRecipe(input, input, undefined, undefined, "sing-box");
      plan.groups[0].members.push({ kind: "builtin", name: "REJECT" });
      plan.rules.unshift({
        type: "DOMAIN",
        value: "ads.example.com",
        policy: { kind: "builtin", name: "REJECT" },
      });
      const path = join(directory, "config.json");
      writeFileSync(path, renderSingBox(input, plan), { mode: 0o600 });
      execFileSync(process.env.PALSPROXY_SING_BOX_BIN!, ["check", "-c", path], {
        timeout: 30000,
        stdio: "pipe",
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
