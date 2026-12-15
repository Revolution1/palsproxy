import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "yaml";
import { manualNodeEditSchema, manualNodeSettingsSchema } from "@palsproxy/contracts";
import { inspectPastedSubscription, parseSubscription } from "../src/import.ts";
import { renderRedactedSubscription, renderSubscription } from "../src/output.ts";

const base = "trojan://synthetic%40password@edge.example.invalid:443?";
const options = "peer=tls.example.invalid&allowInsecure=1&sni=tls.example.invalid&udp=1";

test("Trojan Base64 preserves explicit UDP and TLS settings across import, editing and export", () => {
  const feed = btoa(base + options + "#Travel\r\n" + base + "udp=0&allowInsecure=0#TCP\r\n");
  const { nodes, issues, format } = inspectPastedSubscription(feed);
  assert.equal(format, "base64-uri");
  assert.deepEqual(issues, []);
  assert.deepEqual(parseSubscription(feed, "base64-uri").nodes, nodes);
  const [node, tcp] = nodes;
  assert.equal(node.protocol, "trojan");
  assert.equal(node.password, "synthetic@password");
  assert.equal(node.sni, "tls.example.invalid");
  assert.equal(node.udp, true);
  assert.equal(node.skip_cert_verify, true);
  assert.equal(tcp.protocol, "trojan");
  assert.equal(tcp.udp, false);
  assert.equal(tcp.skip_cert_verify, undefined);
  const { password, ...settings } = node;
  assert.deepEqual(manualNodeEditSchema.parse(manualNodeSettingsSchema.parse(settings)), settings);

  const source_id = crypto.randomUUID();
  const entries = nodes.map(node => ({ node, source_id, node_id: crypto.randomUUID() }));
  const secrets: string[] = [password, node.sni, node.server];
  for (const render of [renderSubscription, renderRedactedSubscription]) {
    const yaml = render("clash-meta", entries);
    const json = render("sing-box", entries);
    const surge = render("surge", entries.slice(0, 1));
    const [a, b] = parse(yaml).proxies;
    assert.equal(a["skip-cert-verify"], true);
    assert.equal(a.udp, true);
    assert.equal(b["skip-cert-verify"], false);
    assert.equal(b.udp, false);
    const [first, second] = JSON.parse(json).outbounds.filter((v: {type: string}) => v.type === "trojan");
    assert.equal(first.tls.insecure, true);
    assert.equal(second.tls.insecure, undefined);
    assert.equal(second.network, "tcp");
    assert.match(surge, /trojan,.*skip-cert-verify=true/);
    if (render === renderRedactedSubscription) {
      for (const secret of secrets)
        assert.ok(!(yaml + json + surge).includes(secret));
    } else {
      const roundTrip = parseSubscription(yaml).nodes;
      assert.deepEqual(roundTrip.map((n, i) => ({ ...n, name: nodes[i].name })), nodes);
    }
  }
});

test("TLS URI aliases work across supported protocols without ambiguous or implicit insecure settings", () => {
  for (const scheme of ["trojan", "anytls", "vless"]) {
    const prefix = scheme + "://aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa@edge.example.invalid:443?security=tls&";
    const parseNode = (query: string) => parseSubscription(prefix + query).nodes[0];
    assert.equal("skip_cert_verify" in parseNode("udp=1"), false);
    const node = parseNode("peer=tls.example.invalid&client_fingerprint=chrome&skip-cert-verify=1&udp=false");
    assert.deepEqual(node, parseNode("sni=tls.example.invalid&fp=chrome&insecure=1&udp=0"));
    assert.equal(node.udp, false);
    for (const bad of ["sni=a.invalid&peer=b.invalid", "allowInsecure=1&insecure=0",
      "udp=false&udp=true", "udp=yes", "insecure=2", "fp=chrome&client-fingerprint=safari"])
      assert.throws(() => parseNode(bad), { code: "source_unsupported_node" });
  }
  const defaults = parseSubscription("trojan://synthetic@edge.example.invalid#Test").nodes[0];
  assert.equal(defaults.port, 443);
  assert.equal("skip_cert_verify" in defaults, false);
  const invalid = inspectPastedSubscription(base + "allowInsecure=invalid");
  assert.deepEqual(invalid.issues, [{ index: 1, protocol: "trojan", field: "allow-insecure" }]);
  const clash = parse(renderSubscription("clash-meta", [
    { source_id: crypto.randomUUID(), node_id: crypto.randomUUID(), node: defaults },
  ])).proxies[0];
  for (const extra of [{ cipher: "unknown" }, { "skip-cert-verify": true, "reality-opts": { "public-key": "A".repeat(43) } }])
    assert.throws(() => parseSubscription(JSON.stringify({ proxies: [{ ...clash, ...extra }] })));
});
