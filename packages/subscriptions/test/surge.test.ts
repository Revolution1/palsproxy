import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  renderSubscription,
  renderRedactedSubscription,
  incompatibleNodeOption,
  configurationContent,
} from "../src/output.ts";
import { recipeNodeRef, builtinRecipe } from "../src/recipe.ts";
import { type RenderNode } from "../src/render.ts";
const make = (node: unknown): RenderNode => ({
  source_id: randomUUID(),
  node_id: randomUUID(),
  node: node as RenderNode["node"],
});
const base = {
  name: "DIRECT,\n[Rule]= #",
  server: "surge.invalid",
  port: 443,
  password: "private-secret",
  udp: true,
};
const supported = [
  { ...base, protocol: "ss", cipher: "aes-128-gcm" },
  {
    ...base,
    protocol: "vmess",
    password: randomUUID(),
    security: "chacha20-poly1305",
    sni: "tls.invalid",
    network: "ws",
    ws_path: "/friends?a=1,b=2",
    ws_host: "host.invalid",
    alpn: ["h2", "http/1.1"],
  },
  { ...base, protocol: "trojan", sni: "tls.invalid" },
  { ...base, protocol: "anytls", sni: "tls.invalid" },
  { ...base, protocol: "hysteria2", sni: "tls.invalid" },
  { ...base, protocol: "socks", username: "user", password: "pass", tls: true },
  {
    ...base,
    protocol: "http",
    username: "user",
    password: "pass",
    tls: true,
    sni: "tls.invalid",
    udp: false,
  },
];
test("Surge projects the Xboard protocol set, quoted values, verified TLS and stable names", () => {
  const nodes = supported.map(make),
    output = renderSubscription("surge", nodes);
  for (const section of ["General", "Proxy", "Proxy Group", "Rule"])
    assert(output.includes(`[${section}]`));
  assert.equal(output.split("\n").filter((line) => line === "[Rule]").length, 1);
  assert.match(output, /FINAL,G-default PalsProxy/);
  const label = "🇭🇰 香港专线 · Streaming / Gaming 03";
  const named = make({ ...supported[0], name: label });
  const prefix = `${label} = `;
  const line = (input: RenderNode[]) => renderSubscription("surge", input)
    .split("\n").find((item) => item.startsWith(prefix));
  assert.ok(line([named]));
  assert.equal(line([nodes[0], named]), line([named, nodes[0]]));
  assert.equal(line([nodes[0], named]), line([named]));
  assert.match(output, /ws-path="\/friends\?a=1,b=2"/);
  assert.match(output, /encrypt-method=chacha20-ietf-poly1305/);
  assert.match(output, /alpn="h2,http\/1.1"/);
  assert.match(output, /socks5-tls, surge.invalid, 443, user, pass/);
  assert.match(output, /https, surge.invalid, 443, user, pass/);
  assert(!output.includes("skip-cert-verify=true"));
  assert(!output.includes("external-controller"));
  const preview = renderRedactedSubscription("surge", nodes);
  for (const secret of [
    "surge.invalid",
    "tls.invalid",
    "host.invalid",
    "private-secret",
  ])
    assert(!preview.includes(secret));
  assert.deepEqual(configurationContent("surge", output), {
    target: "surge",
    format: "conf",
    conf: output,
  });
  const plan = builtinRecipe(nodes.slice(0, 1));
  plan.nodes = plan.nodes.slice(0, 1);
  plan.groups[0]!.members = [
    { kind: "node", ref: recipeNodeRef(nodes[0]!) },
    { kind: "builtin", name: "DIRECT" },
  ];
  plan.rules.unshift({
    type: "DOMAIN-SUFFIX",
    value: "example.com",
    policy: { kind: "builtin", name: "DIRECT" },
  });
  const custom = renderSubscription("surge", nodes, plan, {
    "mixed-port": 9000,
    "log-level": "debug",
  });
  assert.match(custom, /http-listen = 127.0.0.1:9000/);
  assert.match(custom, /socks5-listen = 127.0.0.1:9001/);
  assert.match(custom, /loglevel = verbose/);
  assert.match(custom, /DOMAIN-SUFFIX,example.com,DIRECT/);
  assert(!custom.includes("vmess,"));
});
test("Surge keeps AnyTLS and Trojan with the default fingerprint in previews and downloads", () => {
  const plain = [
    make({ ...base, protocol: "anytls", sni: "tls.invalid", tfo: false }),
    make({ ...base, protocol: "trojan", sni: "tls.invalid", skip_cert_verify: true }),
  ];
  const nodes = plain.map(({ node, ...ids }) => {
    assert(node.protocol === "anytls" || node.protocol === "trojan");
    return { ...ids, node: { ...node, client_fingerprint: "firefox" as const } };
  });
  for (const { node } of nodes) assert.equal(incompatibleNodeOption("surge", node), undefined);
  for (const render of [renderSubscription, renderRedactedSubscription]) {
    assert.equal(render("surge", nodes), render("surge", plain));
  }
  assert.equal(renderSubscription("clash-meta", nodes).match(/client-fingerprint: firefox/g)?.length, 2);
  const outbounds = JSON.parse(renderSubscription("sing-box", nodes)).outbounds;
  assert.equal(outbounds.filter((o: { tls?: { utls?: { fingerprint: string } } }) =>
    o.tls?.utls?.fingerprint === "firefox").length, 2);
});
test("Surge rejects incompatible protocols, transports, UDP semantics and injection without dropping nodes", () => {
  for (const node of [
    { ...base, protocol: "vless", password: randomUUID(), security: "none", network: "grpc" },
    { ...supported[2], network: "ws", ws_path: "/" },
    {
      ...supported[1],
      network: "grpc",
      ws_path: undefined,
      ws_host: undefined,
      grpc_service_name: "pals",
    },
    { ...supported[4], obfs_enabled: true, obfs_password: "secret" },
    { ...supported[4], ports: "443,8443" },
    { ...supported[3], udp: false },
    { ...supported[0], password: "bad\n[Rule]\nFINAL,DIRECT" },
    { ...supported[0], password: 'unsupported"quote' },
    { ...supported[1], ws_host: "a|Injected:yes" },
    { ...supported[2], sni: "off" },
  ])
    assert.throws(() =>
      renderSubscription("surge", [make(supported[0]), make(node)]),
    );
  assert.throws(() =>
    renderSubscription("surge", [make(supported[0])], undefined, {
      "log-level": "silent",
    }),
  );
  const comma = renderSubscription("surge", [
    make({ ...supported[0], password: "comma,secret" }),
  ]);
  assert.match(comma, /password="comma,secret"/);
});

test("Surge VLESS projects native security, transports and redacted credentials", () => {
  const password = randomUUID();
  const publicKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const encryption = "mlkem768x25519plus.native.1rtt." + publicKey;
  const plain = { ...base, protocol: "vless", password, security: "none" };
  const tls = { ...plain, security: "tls", sni: "vless.invalid" };
  const items = [
    make(plain),
    make({ ...tls, flow: "xtls-rprx-vision", alpn: ["h2", "http/1.1"] }),
    make({ ...tls, security: "reality", reality_public_key: publicKey, reality_short_id: "cafe", flow: "xtls-rprx-vision" }),
    make({ ...tls, network: "ws", ws_path: "/socket", ws_host: "ws.invalid", skip_cert_verify: true }),
    make({ ...plain, network: "httpupgrade", httpupgrade_path: "/upgrade", httpupgrade_host: "up.invalid" }),
    make({ ...tls, network: "grpc", grpc_service_name: "/service/tun" }),
    make({ ...tls, network: "xhttp", xhttp_path: "/x?a=1", xhttp_host: "x.invalid", xhttp_mode: "packet-up",
      xhttp_extra: { headers: { Authorization: "Bearer private" }, xPaddingBytes: "10-100", noGRPCHeader: false, xmux: { maxConcurrency: 8 } } }),
    make({ ...tls, encryption }),
  ];
  for (const target of ["surge", "surge-mac"] as const) {
    const config = renderSubscription(target, items);
    const lines = config.split("\n").filter(line => line.includes(" = vless, "));
    assert.equal(lines.length, items.length);
    assert.ok(lines.every(line => line.includes("username=" + password) && !line.includes("password=")));
    assert.match(lines[0]!, /tls=false$/);
    assert.match(lines[1]!, /flow=xtls-rprx-vision, tls=true, skip-cert-verify=false, sni=vless.invalid, alpn="h2,http\/1.1"/);
    assert.ok(lines[2]!.includes("reality-public-key=" + publicKey + ", reality-short-id=cafe, sni=vless.invalid"));
    assert.doesNotMatch(lines[2]!, /skip-cert-verify|tls=false/);
    assert.match(lines[3]!, /ws=true, ws-path=\/socket, ws-headers=Host:ws.invalid, tls=true, skip-cert-verify=true/);
    assert.match(lines[4]!, /ws-http-upgrade=true, ws-path=\/upgrade, ws-headers=Host:up.invalid/);
    assert.match(lines[5]!, /grpc=true, grpc-service-name=\/service\/tun/);
    assert.match(lines[6]!, /xhttp=true, xhttp-path="\/x\?a=1", xhttp-host=x.invalid, xhttp-mode=packet-up/);
    assert.match(lines[6]!, /xhttp-headers="Authorization:Bearer private", xhttp-padding-bytes=10-100, xhttp-no-grpc-header=false, xhttp-xmux-max-concurrency=8/);
    assert.ok(lines[7]!.includes("encryption=" + encryption));
    const safe = renderRedactedSubscription(target, items);
    assert.equal(safe.match(/ = vless, /g)?.length, items.length);
    for (const secret of [publicKey, password, "cafe", "Bearer private", "/service/tun", "vless.invalid", "ws.invalid", "surge.invalid"])
      assert(!safe.includes(secret));
  }
});

test("Surge rejects VLESS options it cannot preserve before generating a policy", () => {
  const node = { ...base, protocol: "vless", password: randomUUID(), sni: "vless.invalid" };
  for (const [options, reason] of [
    [{ network: "h2" }, "transport"],
    [{ udp: false }, "transport"],
    [{ network: "grpc", security: "none", sni: undefined }, "transport"],
    [{ network: "xhttp", xhttp_extra: { downloadSettings: { address: "down.invalid", port: 443, network: "xhttp" } } }, "XHTTP"],
    [{ network: "xhttp", xhttp_extra: { headers: { "X-Test": "ok|Injected:yes" } } }, "value"],
    [{ network: "ws", ws_host: "a|Injected:yes" }, "value"],
    [{ ech_dns: {} }, "ECH"],
  ] as const) {
    const item = make({ ...node, ...options });
    assert.equal(incompatibleNodeOption("surge-mac", item.node), reason);
    assert.throws(() => renderSubscription("surge", [item]));
  }
});
