import test from "node:test";
import assert from "node:assert/strict";
import {
  manualNodeSchema,
  manualNodeEditSchema,
  managedNodeSettingsSchema,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import { renderMihomo, type RenderNode } from "../src/render.ts";
import { renderSingBox, renderRedactedSingBox } from "../src/sing-box.ts";
const raw = {
  name: "Naive",
  protocol: "naive",
  server: "node.example.invalid",
  port: 443,
  username: "alice",
  password: "p:a@ss",
  sni: "tls.example.invalid",
  udp: false,
};

test("Naive URI and base64 imports preserve named credentials and mandatory verified TLS", () => {
  const uri =
    "naive+https://alice:p%3Aa%40ss@node.example.invalid?sni=tls.example.invalid#Naive";
  for (const [text, format] of [
    [uri, "uri"],
    [btoa(uri), "base64-uri"],
  ] as const) {
    const result = parseSubscription(text, format);
    assert.deepEqual(result.nodes, [raw]);
  }
  const node = manualNodeSchema.parse(raw),
    entry: RenderNode = {
      source_id: crypto.randomUUID(),
      node_id: crypto.randomUUID(),
      node,
    };
  const config = JSON.parse(renderSingBox([entry]));
  const outbound = config.outbounds.find((v: any) => v.type === "naive");
  assert.equal(outbound.username, raw.username);
  assert.equal(outbound.password, raw.password);
  assert.deepEqual(outbound.tls, { enabled: true, server_name: raw.sni });
  assert.equal(outbound.quic, undefined);
  assert.equal(outbound.udp_over_tcp, undefined);
  const preview = renderRedactedSingBox([entry]);
  for (const secret of [raw.username, raw.password, raw.server, raw.sni])
    assert(!preview.includes(secret));
  assert.throws(() => renderMihomo([entry]), {
    code: "mihomo_unsupported_protocol",
  });
});

test("Naive contracts reject downgrade, extra transport and invalid identities while preserving omitted passwords", () => {
  for (const changes of [
    { udp: "true" },
    { tls: false },
    { username: "" },
    { username: "name:password" },
    { network: "ws" },
    { alpn: ["h3"] },
    { quic: "true" },
    { quic: null },
    { udp_over_tcp: true },
    { insecure: true },
  ])
    assert.equal(
      manualNodeSchema.safeParse({ ...raw, ...changes }).success,
      false,
      JSON.stringify(changes),
    );
  const { password, ...edit } = raw;
  assert.equal(manualNodeEditSchema.safeParse(edit).success, true);
  assert.equal(
    manualNodeEditSchema.safeParse({ ...edit, password: "" }).success,
    false,
  );
  for (const uri of [
    "naive+http://alice:pass@host",
    "naive+https://alice:pass@host:0",
    "naive+https://alice:pass@host?insecure=1",
    "naive+https://alice:pass@host?sni=a&sni=b",
    "naive+https://alice:pass@host?quic=1",
    "naive+https://alice:pass@host?quic=true&quic=false",
    "naive+https://alice@host",
    "naive+quic://alice:pass@host",
  ])
    assert.throws(() => parseSubscription(uri));
  const settings = {
    protocol: "naive",
    listen: "127.0.0.1",
    port: 443,
    server: "node.example.invalid",
    server_port: 443,
    server_name: "tls.example.invalid",
    certificate_ref: "main",
  };
  assert.equal(managedNodeSettingsSchema.safeParse(settings).success, true);
  assert.equal(managedNodeSettingsSchema.safeParse({...settings, quic: true}).success, true);
  assert.equal(managedNodeSettingsSchema.safeParse({...settings, udp_over_tcp: true}).success, true);
  assert.equal(managedNodeSettingsSchema.safeParse({...settings, udp_over_tcp: null}).success, false);
  for (const changes of [
    { certificate_ref: undefined },
    { server_name: undefined },
    { tls_enabled: false },
    { network: "ws" },
    { transport: "udp" },
    { padding_scheme: ["stop=1"] },
  ])
    assert.equal(
      managedNodeSettingsSchema.safeParse({ ...settings, ...changes }).success,
      false,
    );
});

test("Naive UDP over TCP is opt-in in URI and sing-box output", () => {
  const parsed = parseSubscription("naive+https://alice:pass@node.example.invalid?udp-over-tcp=true", "uri");
  assert.equal(parsed.nodes[0].udp, true);
  const node = manualNodeSchema.parse({...raw, udp: true});
  const config = JSON.parse(renderSingBox([{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}]));
  assert.deepEqual(config.outbounds.find((outbound: any) => outbound.type === "naive").udp_over_tcp, {enabled:true,version:2});
  for (const suffix of ["udp-over-tcp=1", "udp-over-tcp=true&udp-over-tcp=false"]) {
    assert.throws(() => parseSubscription("naive+https://alice:pass@node.example.invalid?" + suffix, "uri"));
  }
});

test("Naive HTTP/3 survives source import and sing-box rendering", () => {
  const parsed = parseSubscription("naive+https://alice:pass@node.example.invalid?quic=true", "uri");
  assert.equal(parsed.nodes[0].protocol, "naive");
  assert.equal("quic" in parsed.nodes[0] && parsed.nodes[0].quic, true);
  const node = manualNodeSchema.parse({...raw, quic: true});
  const config = JSON.parse(renderSingBox([{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}]));
  assert.equal(config.outbounds.find((outbound: any) => outbound.type === "naive").quic, true);
  assert.equal(config.outbounds.find((outbound: any) => outbound.type === "naive").udp_over_tcp, undefined);
});
