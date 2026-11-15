import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  manualNodeSchema,
  tuicNodeSettingsSchema,
  privateNodeConfigSchema,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import {
  renderSubscription,
  renderRedactedSubscription,
} from "../src/output.ts";
import { projectManagedNode } from "../src/managed.ts";

test("TUIC v5 relay modes, congestion and ordered ALPN survive URI, Clash and managed projections", () => {
  for (const udp_relay_mode of ["native", "quic"] as const)
    for (const congestion_control of ["cubic", "new_reno", "bbr"] as const) {
      const uuid = crypto.randomUUID(),
        member = crypto.randomUUID();
      const node = parseSubscription(
        `tuic://${uuid}:private-pass@node.invalid:443?alpn=palsproxy-test,h3&udp_relay_mode=${udp_relay_mode}&congestion_control=${congestion_control}`,
      ).nodes[0];
      assert.equal(node.protocol, "tuic");
      if (node.protocol !== "tuic") throw Error();
      assert.deepEqual(node.alpn, ["palsproxy-test", "h3"]);
      assert.equal(node.udp_relay_mode, udp_relay_mode);
      const item = {
        source_id: crypto.randomUUID(),
        node_id: crypto.randomUUID(),
        node,
      };
      const text = renderSubscription("clash-meta", [item]),
        proxy = parse(text).proxies[0];
      assert.equal(proxy["udp-relay-mode"], udp_relay_mode);
      assert.equal(proxy["congestion-controller"], congestion_control);
      assert.deepEqual(
        { ...parseSubscription(text).nodes[0], name: node.name },
        node,
      );
      const outbound = JSON.parse(
        renderSubscription("sing-box", [item]),
      ).outbounds.find((v: any) => v.type === "tuic");
      assert.equal(outbound.udp_relay_mode, udp_relay_mode);
      assert.deepEqual(outbound.tls.alpn, node.alpn);
      assert.equal(outbound.tls.insecure, undefined);
      for (const target of ["clash-meta", "sing-box"] as const)
        for (const secret of [uuid, "private-pass", "node.invalid"])
          assert(!renderRedactedSubscription(target, [item]).includes(secret));
      const config = privateNodeConfigSchema.parse({
        node_id: item.node_id,
        machine_id: crypto.randomUUID(),
        revision: 1,
        settings: {
          protocol: "tuic",
          listen: "127.0.0.1",
          port: 443,
          server: "node.invalid",
          server_port: 443,
          server_name: "node.invalid",
          certificate_ref: "main",
          udp_relay_mode,
          alpn: node.alpn,
          congestion_control,
        },
        members: [{ member_id: member, uuid, password: "a".repeat(64) }],
      });
      const managed = projectManagedNode(
        {
          source_id: item.source_id,
          node_id: item.node_id,
          machine_id: config.machine_id,
          revision: 1,
          name: "Managed",
          config,
        },
        member,
      )!.node;
      assert.equal(managed.protocol, "tuic");
      if (managed.protocol !== "tuic") throw Error();
      assert.deepEqual(managed.alpn, node.alpn);
      assert.equal(managed.udp_relay_mode, udp_relay_mode);
    }
});
test("TUIC retains legacy shape and rejects unsupported relay, invalid ALPN and v4 token configs", () => {
  const legacy = {
    name: "Legacy",
    protocol: "tuic",
    server: "node.invalid",
    port: 443,
    password: "secret",
    uuid: crypto.randomUUID(),
    sni: "node.invalid",
    alpn: ["h3"],
    congestion_control: "cubic",
    udp: true,
  };
  assert.deepEqual(manualNodeSchema.parse(legacy), legacy);
  for (const alpn of [
    [""],
    ["h3", "h3"],
    ["bad\nprotocol"],
    ["a".repeat(256)],
    ["非 ASCII"],
  ]) {
    assert(!manualNodeSchema.safeParse({ ...legacy, alpn }).success);
    assert(
      !tuicNodeSettingsSchema.safeParse({
        protocol: "tuic",
        listen: "127.0.0.1",
        port: 443,
        server: "node.invalid",
        server_port: 443,
        server_name: "node.invalid",
        certificate_ref: "main",
        alpn,
      }).success,
    );
  }
  for (const udp_relay_mode of ["stream", "tcp", ""])
    assert(!manualNodeSchema.safeParse({ ...legacy, udp_relay_mode }).success);
  assert.throws(() =>
    parseSubscription(
      `tuic://${legacy.uuid}:secret@node.invalid:443?udp_relay_mode=unknown`,
    ),
  );
  assert.throws(() =>
    parseSubscription(
      "proxies:\n- {name: v4, type: tuic, server: node.invalid, port: 443, token: secret}",
    ),
  );
});
