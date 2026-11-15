import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
} from "@palsproxy/contracts";
import {
  renderMihomo,
  renderRedactedMihomo,
  RenderError,
} from "../src/render.ts";
import { renderSingBox, renderRedactedSingBox } from "../src/sing-box.ts";
for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(`${protocol} legacy H2 projects distinct fields and checks client support`, () => {
    const node = manualNodeSchema.parse({
      name: "H2",
      protocol,
      ...(protocol === "vless" ? { udp: false } : {}),
      server: "node.example.invalid",
      port: 443,
      password:
        protocol === "trojan"
          ? "test-password"
          : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sni: "node.example.invalid",
      network: "h2",
      h2_path: "/private-path",
      h2_host: "private.example.invalid",
    });
    const entry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
    const out = JSON.parse(renderSingBox([entry])).outbounds.find(
      (v: { type: string }) => v.type === protocol,
    );
    assert.deepEqual(out.transport, {
      type: "http",
      path: "/private-path",
      host: ["private.example.invalid"],
    });
    assert(!renderRedactedSingBox([entry]).includes("private.example.invalid"));
    if (protocol === "trojan")
      assert.throws(
        () => renderMihomo([entry]),
        (e: unknown) =>
          e instanceof RenderError && e.code === "mihomo_unsupported_transport",
      );
    else {
      const proxy = parse(renderMihomo([entry])).proxies[0];
      assert.equal(proxy.network, "h2");
      assert.deepEqual(proxy["h2-opts"], {
        path: "/private-path",
        host: ["private.example.invalid"],
      });
      assert(!renderRedactedMihomo([entry]).includes("private-path"));
    }
    const settings = {
      protocol,
      listen: "127.0.0.1",
      port: 443,
      server: "node.example.invalid",
      server_port: 443,
      server_name: "node.example.invalid",
      certificate_ref: "main",
      network: "h2",
      h2_path: "/private-path",
    };
    assert(managedNodeSettingsSchema.safeParse(settings).success);
    for (const invalid of [
      { ws_path: "/" },
      { httpupgrade_host: "mixed.invalid" },
      { grpc_service_name: "mixed" },
      { xhttp_mode: "auto" },
      { network: "tcp" },
      { h2_host: "bad\nhost" },
      { h2_path: null },
      { flow: "xtls-rprx-vision" },
    ]) {
      assert(!manualNodeSchema.safeParse({ ...node, ...invalid }).success);
      assert(
        !managedNodeSettingsSchema.safeParse({ ...settings, ...invalid })
          .success,
      );
    }
  });
import { parseSubscription } from "../src/import.ts";
import { stringify } from "yaml";
for (const protocol of ["trojan", "vmess", "vless"] as const)
  test(`${protocol} H2 URI aliases preserve fields and reject mixed options`, () => {
    const password =
      protocol === "trojan"
        ? "test-password"
        : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    for (const alias of ["h2", "http"]) {
      const wire = {
        v: "2",
        add: "node.example.invalid",
        port: "443",
        id: password,
        aid: "0",
        net: alias,
        type: alias,
        path: "/proxy",
        host: "h2.example.invalid",
        tls: "tls",
      };
      const uri =
        protocol === "vmess"
          ? "vmess://" + btoa(JSON.stringify(wire))
          : `${protocol}://${password}@node.example.invalid:443?security=tls&type=${alias}&path=%2Fproxy&host=h2.example.invalid`;
      const node = parseSubscription(uri).nodes[0];
      assert(
        node.protocol === "trojan" ||
          node.protocol === "vmess" ||
          node.protocol === "vless",
      );
      assert.equal(node.network, "h2");
      assert.equal(node.h2_path, "/proxy");
      assert.equal(node.h2_host, "h2.example.invalid");
      if (protocol !== "trojan") {
        const projected = protocol === "vless" ? { ...node, udp: false } : node;
        const proxy = parse(
          renderMihomo([
            {
              source_id: crypto.randomUUID(),
              node_id: crypto.randomUUID(),
              node: projected,
            },
          ]),
        ).proxies[0];
        assert.deepEqual(
          {
            ...parseSubscription(stringify({ proxies: [proxy] })).nodes[0],
            name: node.name,
          },
          projected,
        );
        assert.throws(() =>
          parseSubscription(
            stringify({
              proxies: [
                {
                  ...proxy,
                  "h2-opts": {
                    path: "/proxy",
                    host: ["a.invalid", "A.invalid"],
                  },
                },
              ],
            }),
          ),
        );
      }
      if (protocol !== "vmess")
        for (const extra of [
          "&mode=auto",
          "&serviceName=ignored",
          "&flow=xtls-rprx-vision",
          "&host=duplicate.invalid",
        ])
          assert.throws(() => parseSubscription(uri + extra));
      else
        assert.throws(() =>
          parseSubscription(
            "vmess://" + btoa(JSON.stringify({ ...wire, mode: "auto" })),
          ),
        );
    }
  });

test("Mihomo rejects broken VLESS H2 UDP or multiplexing without changing transport or silently dropping nodes", () => {
  for (const security of ["tls", "none"]) {
    const node = manualNodeSchema.parse({
      name: "H2 VLESS",
      protocol: "vless",
      server: "node.invalid",
      port: 443,
      password: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      network: "h2",
      security,
      ...(security === "tls" ? { sni: "node.invalid" } : {}),
    });
    assert.equal(node.protocol, "vless");
    if (node.protocol !== "vless") throw new Error("wrong protocol");
    const entry = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
    for (const render of [renderMihomo, renderRedactedMihomo]) {
      assert.throws(() => render([entry]), /mihomo_h2_vless_unavailable/);
      assert.throws(
        () =>
          render([
            {
              ...entry,
              node: {
                ...node,
                udp: false,
                multiplex: { protocol: "yamux", padding: false },
              },
            },
          ]),
        /mihomo_h2_vless_unavailable/,
      );
      const proxy: {network:string;udp:boolean} = parse(render([{ ...entry, node: { ...node, udp: false } }]))
        .proxies[0];
      assert.equal(proxy.network, "h2");
      assert.equal(proxy.udp, false);
    }
  }
});
