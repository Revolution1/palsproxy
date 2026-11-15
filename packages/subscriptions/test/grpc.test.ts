import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
  grpcServiceNameSchema,
  grpcClientServiceNameSchema,
  grpcClientServiceName,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import { renderMihomo, renderRedactedMihomo } from "../src/render.ts";
import { renderSingBox } from "../src/sing-box.ts";
for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(`${protocol} gRPC transport survives client output and Clash import`, () => {
    const node = manualNodeSchema.parse({
      name: "gRPC",
      protocol,
      server: "node.example.invalid",
      port: 443,
      password:
        protocol === "trojan"
          ? "test-password"
          : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sni: "node.example.invalid",
      network: "grpc",
      grpc_service_name: "private-service",
    });
    const entry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
    const output = renderMihomo([entry]);
    assert.equal(
      parse(output).proxies[0]["grpc-opts"]["grpc-service-name"],
      "private-service",
    );
    assert.deepEqual(
      { ...parseSubscription(output).nodes[0], name: node.name },
      node,
    );
    const outbound = JSON.parse(renderSingBox([entry])).outbounds.find(
      (v: { type: string }) => v.type === protocol,
    );
    assert.deepEqual(outbound.transport, {
      type: "grpc",
      service_name: "private-service",
    });
    assert(!renderRedactedMihomo([entry]).includes("private-service"));
    const settings = {
      protocol,
      listen: "127.0.0.1",
      port: 8443,
      server: "node.example.invalid",
      server_port: 443,
      server_name: "node.example.invalid",
      certificate_ref: "main",
      network: "grpc",
      grpc_service_name: "private-service",
    };
    assert(managedNodeSettingsSchema.safeParse(settings).success);
    for (const invalid of [
      { ws_path: "/" },
      { ws_host: "" },
      { grpc_service_name: null },
      { grpc_service_name: "bad\nname" },
      { network: "tcp" },
      { network: "ws" },
      { flow: "xtls-rprx-vision" },
    ]) {
      assert(!manualNodeSchema.safeParse({ ...node, ...invalid }).success);
      assert(
        !managedNodeSettingsSchema.safeParse({ ...settings, ...invalid })
          .success,
      );
    }
    for (const unsupported of [
      "shadowsocks",
      "anytls",
      "http",
      "socks",
      "hysteria",
      "hysteria2",
      "tuic",
      "naive",
      "mieru",
    ])
      assert(
        !managedNodeSettingsSchema.safeParse({
          ...settings,
          protocol: unsupported,
        }).success,
      );
  });
for (const protocol of ["trojan", "vless"])
  test(`${protocol} gRPC URI preserves service and rejects ignored parameters`, () => {
    const credential =
      protocol === "trojan"
        ? "test-password"
        : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const base = `${protocol}://${credential}@node.example.invalid:443?security=tls&type=grpc`;
    const imported = parseSubscription(
      base + "&serviceName=palsproxy.test&mode=gun",
    ).nodes[0];
    assert(imported.protocol === "trojan" || imported.protocol === "vless");
    assert.equal(imported.network, "grpc");
    assert.equal(imported.grpc_service_name, "palsproxy.test");
    const defaults = parseSubscription(base).nodes[0];
    assert(defaults.protocol === "trojan" || defaults.protocol === "vless");
    assert.equal(defaults.grpc_service_name, "GunService");
    for (const suffix of [
      "&path=/ignored",
      "&host=ignored.invalid",
      "&mode=multi",
      "&mode=gun&mode=gun",
      "&serviceName=a&serviceName=b",
      "&serviceName=",
      "&serviceName=bad%0Aname",
      "&flow=xtls-rprx-vision",
    ])
      assert.throws(() => parseSubscription(base + suffix));
    assert.throws(() =>
      parseSubscription(
        base.replace("type=grpc", "type=tcp") + "&serviceName=ignored",
      ),
    );
    assert.throws(() =>
      parseSubscription(base.replace("type=grpc", "type=ws") + "&mode=gun"),
    );
  });
test("VMess gRPC URI maps Xboard path to service name without accepting mixed transport fields", () => {
  const wire = {
    v: "2",
    ps: "VMess gRPC",
    add: "node.example.invalid",
    port: "443",
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    aid: "0",
    net: "grpc",
    type: "grpc",
    host: "",
    path: "palsproxy.vmess",
    tls: "tls",
  };
  const parseWire = (value: unknown) =>
    parseSubscription("vmess://" + btoa(JSON.stringify(value))).nodes[0];
  for (const type of ["grpc", "none", "gun"]) {
    const node = parseWire({ ...wire, type });
    assert(node.protocol === "vmess");
    assert.equal(node.network, "grpc");
    assert.equal(node.grpc_service_name, "palsproxy.vmess");
    assert.equal(node.ws_path, undefined);
  }
  const defaults = parseWire({ ...wire, path: "" });
  assert(defaults.protocol === "vmess");
  assert.equal(defaults.grpc_service_name, "GunService");
  for (const change of [
    { type: "multi" },
    { type: "ws" },
    { host: "ignored.invalid" },
    { path: "bad/name" },
    { path: "bad\nname" },
    { net: "tcp" },
    { tls: "invalid" },
  ])
    assert.throws(() => parseWire({ ...wire, ...change }));
});

for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(`${protocol} absolute gRPC methods survive source import and preserve the client path`, () => {
    const node = manualNodeSchema.parse({
      name: "Custom gRPC",
      protocol,
      server: "node.example.invalid",
      port: 443,
      password:
        protocol === "trojan"
          ? "test-password"
          : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sni: "node.example.invalid",
      network: "grpc",
      grpc_service_name: "/friends/nested/Stream",
    });
    assert(
      node.protocol === "trojan" ||
        node.protocol === "vmess" ||
        node.protocol === "vless",
    );
    assert(node.grpc_service_name);
    const entry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
    const yaml = renderMihomo([entry]);
    assert.equal(
      parse(yaml).proxies[0]["grpc-opts"]["grpc-service-name"],
      node.grpc_service_name,
    );
    assert.deepEqual(
      { ...parseSubscription(yaml).nodes[0], name: node.name },
      node,
    );
    assert.throws(() => renderSingBox([entry]), {
      code: "sing_box_unsupported_transport",
    });
    const canonical = {
      ...entry,
      node: { ...node, grpc_service_name: "/friends/Tun" },
    };
    assert.equal(
      JSON.parse(renderSingBox([canonical])).outbounds.find(
        (v: { type: string }) => v.type === protocol,
      ).transport.service_name,
      "friends",
    );
    const nested = {
      ...entry,
      node: { ...node, grpc_service_name: "/friends/nested/Tun" },
    };
    assert.throws(() => renderSingBox([nested]), {
      code: "sing_box_unsupported_transport",
    });
    assert(!renderRedactedMihomo([entry]).includes("/friends/nested/Stream"));
    const wire =
      protocol === "vmess"
        ? "vmess://" +
          btoa(
            JSON.stringify({
              v: "2",
              ps: node.name,
              add: node.server,
              port: "443",
              id: node.password,
              aid: "0",
              net: "grpc",
              type: "grpc",
              path: node.grpc_service_name,
              tls: "tls",
            }),
          )
        : `${protocol}://${node.password}@${node.server}:443?type=grpc&security=tls&serviceName=${encodeURIComponent(node.grpc_service_name)}`;
    const imported = parseSubscription(wire).nodes[0];
    assert(
      imported.protocol === "trojan" ||
        imported.protocol === "vmess" ||
        imported.protocol === "vless",
    );
    assert.equal(imported.grpc_service_name, node.grpc_service_name);
  });

test("gRPC server aliases and client paths have distinct schemas without accepting ambiguous method names", () => {
  for (const value of [
    "palsproxy",
    "palsproxy.test",
    "/friends/nested/Stream",
    "/friends/Tun",
  ])
    assert(grpcClientServiceNameSchema.safeParse(value).success);
  assert(
    grpcServiceNameSchema.safeParse("/friends/nested/Stream|MultiStream")
      .success,
  );
  assert(
    !grpcClientServiceNameSchema.safeParse("/friends/nested/Stream|MultiStream")
      .success,
  );
  assert.equal(
    grpcClientServiceName("/friends/nested/Stream|MultiStream"),
    "/friends/nested/Stream",
  );
  for (const value of [
    "",
    "/",
    "/Stream",
    "//service/Stream",
    "/service//Stream",
    "/service/Stream/",
    "/service/../Stream",
    "/./Stream",
    "/service/Stream|Stream",
    "/service/Stream|",
    "/service/Stream|Multi|Other",
    "/service%2Fother/Stream",
    "/service/Stream?query",
    "/service/Stream#fragment",
    "/service/Stream\n",
    "/service/space name",
    "legacy/path",
    "x".repeat(129),
  ])
    assert(!grpcServiceNameSchema.safeParse(value).success, value);
});
