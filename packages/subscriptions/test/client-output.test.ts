import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import { manualNodeSchema, nodeListTargetSchema } from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import {
  renderRedactedSubscription,
  renderSubscription,
} from "../src/output.ts";
import { builtinRecipe } from "../src/recipe.ts";
import type { RenderNode } from "../src/render.ts";

const source_id = crypto.randomUUID();
function make(options: Record<string, unknown>): RenderNode {
  return {
    source_id,
    node_id: crypto.randomUUID(),
    node: manualNodeSchema.parse({
      name: "香港 01",
      server: "edge.example.invalid",
      port: 443,
      password: "fixture-secret",
      ...options,
    }),
  };
}
const ss = make({ protocol: "ss", cipher: "aes-128-gcm" });
const anytls = make({
  protocol: "anytls",
  sni: "tls.example.invalid",
  client_fingerprint: "firefox",
  name: "新加坡",
});
const trojan = make({
  protocol: "trojan",
  sni: "tls.example.invalid",
  name: "东京",
  network: "ws",
  ws_path: "/proxy",
  ws_host: "ws.example.invalid",
});
const uuid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
test("node list dialects preserve planned order and names without internal metadata or routing", () => {
  const nodes = [ss, anytls, trojan];
  const plan = builtinRecipe(nodes);
  plan.nodes.reverse();
  plan.nodes[0].name = "New name";
  for (const target of nodeListTargetSchema.options) {
    const output = renderSubscription(target, nodes, plan);
    const preview = renderRedactedSubscription(target, nodes, plan);
    const decode = (text: string) =>
      target === "v2ray" ? Buffer.from(text, "base64").toString() : text;
    assert(!decode(preview).includes("fixture-secret"));
    assert(!decode(preview).includes("example.invalid"));
    assert(!decode(output).includes(source_id));
    assert(!decode(output).includes("proxy-groups"));
    if (target === "json") {
      assert.deepEqual(
        JSON.parse(output).map((n: any) => n.name),
        ["New name", "新加坡", "香港 01"],
      );
    } else if (target === "egern") {
      const list = parse(output).proxies;
      assert.equal(list[0].trojan.websocket.path, "/proxy");
      assert.equal(list[0].trojan.websocket.host, "ws.example.invalid");
      assert.equal(list[1].anytls.password, anytls.node.password);
      assert.equal(list[2].shadowsocks.method, "aes-128-gcm");
    } else if (target === "stash" || target === "shadowrocket") {
      assert.deepEqual(
        parse(output).proxies.map((n: any) => n.type),
        ["trojan", "anytls", "ss"],
      );
    } else if (target === "uri" || target === "v2ray") {
      assert.deepEqual(
        parseSubscription(output).nodes.map((n) => n.name),
        ["New name", "新加坡", "香港 01"],
      );
      assert.equal(parseSubscription(preview).nodes[2].password, "REDACTED");
    } else {
      const lines = output.split("\n");
      assert.equal(lines.length, 3);
      assert.match(
        lines[0],
        target === "quantumult-x"
          ? /^trojan=edge.*obfs=wss.*tag=New name$/
          : /^New name=trojan,/,
      );
      assert.match(
        lines[2],
        target === "loon"
          ? /^香港 01=shadowsocks,.*aes-128-gcm,"fixture-secret"/
          : target === "surfboard"
            ? /^香港 01=ss,.*encrypt-method=aes-128-gcm/
            : /^shadowsocks=edge.*method=aes-128-gcm/,
      );
    }
  }
});
test("URI and V2Ray exports round-trip UTF-8, IPv6, escaped credentials, TLS and transport fields", () => {
  const nodes = [
    ss,
    make({
      protocol: "ss",
      cipher: "aes-128-gcm",
      name: "Plugin",
      plugin: { type: "obfs", mode: "tls", host: "edge.example.invalid" },
    }),
    anytls,
    trojan,
    make({
      name: "台北 💡",
      protocol: "trojan",
      server: "2001:db8::1",
      password: "含有 @/?#%:",
      sni: "test.invalid",
      skip_cert_verify: true,
    }),
    make({
      name: "WS",
      protocol: "vmess",
      password: uuid,
      network: "ws",
      ws_path: "/web",
      sni: "vm.example.invalid",
    }),
    make({
      name: "RPC",
      protocol: "vless",
      password: uuid,
      network: "grpc",
      grpc_service_name: "Demo",
      sni: "tls.example.invalid",
    }),
    make({
      name: "H2",
      protocol: "hysteria2",
      sni: "tls.example.invalid",
      obfs_enabled: true,
      obfs_password: "obfs key",
    }),
    make({ name: "HY", protocol: "hysteria", sni: "tls.example.invalid" }),
    make({ name: "TUIC", protocol: "tuic", sni: "tls.example.invalid", uuid }),
    make({ name: "Web", protocol: "http", tls: true, username: "test@user" }),
    make({ name: "SOCKS", protocol: "socks", username: "test/user" }),
    make({
      name: "Naive",
      protocol: "naive",
      sni: "tls.example.invalid",
      username: "test@user",
      quic: true,
    }),
  ];
  const uri = renderSubscription("uri", nodes);
  assert.equal(
    Buffer.from(renderSubscription("v2ray", nodes), "base64").toString(),
    uri,
  );
  for (const item of nodes) {
    const loaded = parseSubscription(renderSubscription("uri", [item]))
      .nodes[0];
    assert.equal(
      renderSubscription("uri", [{ ...item, node: loaded }]),
      renderSubscription("uri", [item]),
    );
  }
  assert.equal(parseSubscription(uri).nodes.length, nodes.length);
});
test("line formats distinguish positional credentials, port lists and VMess ciphers", () => {
  const http = make({ protocol: "http", username: "alice", tls: false });
  assert.match(
    renderSubscription("loon", [http]),
    /,443,alice,"fixture-secret"/,
  );
  assert.match(
    renderSubscription("surfboard", [http]),
    /,443,alice,fixture-secret/,
  );
  assert.match(
    renderSubscription("quantumult-x", [http]),
    /,username=alice,password=fixture-secret/,
  );
  const vmess = make({
    protocol: "vmess",
    security: "aes-128-gcm",
    password: uuid,
    tls: false,
  });
  assert.match(
    renderSubscription("quantumult-x", [vmess]),
    /,method=chacha20-poly1305,/,
  );
  const hy = make({
    protocol: "hysteria2",
    sni: "tls.example.invalid",
    ports: "1000,1002-2000",
    hop_interval: 15,
  });
  assert.match(
    renderSubscription("loon", [hy]),
    /server-ports="1000,1002-2000",hop-interval=15/,
  );
  assert.match(
    renderSubscription("surfboard", [hy]),
    /port-hopping="1000;1002-2000",port-hopping-interval=15/,
  );
  assert.match(
    renderSubscription("quantumult-x", [hy]),
    /port-hopping=1000,1002-2000,port-hopping-interval=15/,
  );
  const bad = make({
    protocol: "anytls",
    sni: "tls.example.invalid",
    alpn: ["测".repeat(100)],
  });
  assert.throws(() => renderSubscription("quantumult-x", [bad]));
});
test("line injection and restricted node exports are refused, stable duplicate names remain unique", () => {
  const bad = make({
    protocol: "ss",
    cipher: "aes-128-gcm",
    password: "first\nInjected=next",
  });
  for (const target of ["loon", "surfboard", "quantumult-x"] as const)
    assert.throws(() => renderSubscription(target, [bad]));
  for (const target of nodeListTargetSchema.options)
    assert.throws(() =>
      renderSubscription(target, [
        { ...ss, blocked_hostnames: ["test.invalid"] },
      ]),
    );
  const names = JSON.parse(
    renderSubscription("json", [ss, { ...ss, node_id: crypto.randomUUID() }]),
  ).map((n: any) => n.name);
  assert.deepEqual(names.sort(), ["香港 01", "香港 01 (2)"]);
});

test("profile and list exports preserve brackets and use the same opt-in ID in previews and downloads", () => {
  const name = "[示例]香港 01";
  const item = { ...ss, node: { ...ss.node, name } };
  const identified = JSON.parse(renderSubscription("json", [item], undefined, {}, { appendNodeId: true }))[0].name;
  assert.match(identified, /^\[示例\]香港 01 \[[a-f0-9]{8}\]$/);
  for (const target of ["clash-meta", "surge", "surge-mac", "sing-box", "auto", ...nodeListTargetSchema.options] as const) {
    for (const appendNodeId of [false, true]) {
      const expected = appendNodeId ? identified : name;
      for (const render of [renderSubscription, renderRedactedSubscription]) {
        const text = render(target, [item], undefined, {}, { appendNodeId });
        const raw = target === "auto" || target === "v2ray"
          ? Buffer.from(text, "base64").toString() : text;
        const decoded = decodeURIComponent(raw);
        assert.ok(decoded.includes(expected), target);
        assert.equal(decoded.includes(identified), appendNodeId, target);
        assert.ok(!decoded.includes("N- " + name), target);
        if (target === "surge" || target === "surge-mac") {
          assert.ok(decoded.includes("\n" + expected + " = ss,"));
          assert.ok(decoded.includes(" = select, " + expected));
        }
      }
    }
  }
});

test("Surge keeps cleaned duplicates, builtin policies, and generated groups distinct", () => {
  const nodes = ["[HK]01", "[HK]01", "[HK]01 (2)", "DIRECT", "G-default PalsProxy", "//hidden", "a=b", "a,b"]
    .map((name) => make({ name, protocol: "ss", cipher: "aes-128-gcm" }));
  const names = (items: RenderNode[]) => renderSubscription("surge", items)
    .split("[Proxy]\n")[1].split("\n\n")[0].split("\n").map((line) => line.split(" = ")[0]);
  const labels = names(nodes);
  assert.equal(new Set(labels).size, nodes.length);
  assert.deepEqual(names([...nodes].reverse()).reverse(), labels);
  assert.ok(labels.includes("[HK]01 (3)"));
  assert.equal(labels[2], "[HK]01 (2)");
  assert.equal(labels[3], "DIRECT (2)");
  assert.equal(labels[4], "G-default PalsProxy (2)");
  assert.equal(labels[5], "hidden");
});
