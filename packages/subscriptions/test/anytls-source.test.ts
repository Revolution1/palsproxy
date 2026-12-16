import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {renderSingBox} from '../src/sing-box.ts';
import {renderSurge} from '../src/surge.ts';
import {manualNodeEditSchema,manualNodeSettingsSchema} from '@palsproxy/contracts';
import {incompatibleNodeOption} from '../src/transport.ts';
import {inspectPastedSubscription,parsePastedSubscription,parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';

test('AnyTLS URI and Clash round trip with verified TLS and credential redaction',()=>{
 const input='anytls://secret%40value@node.example.invalid:443?sni=tls.example.invalid&insecure=0#Friends';
 const node=parseSubscription(input).nodes[0];
 assert.equal(node.protocol,'anytls');assert.equal(node.password,'secret@value');
 const item={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const text=renderMihomo([item]),proxy=parse(text).proxies[0];
 assert.equal(proxy.type,'anytls');assert.equal(proxy.sni,'tls.example.invalid');assert.equal(proxy['skip-cert-verify'],false);assert.equal(proxy.udp,true);
 const imported=parseSubscription(text).nodes[0];assert.deepEqual({...imported,name:node.name},node);
 const safe=renderRedactedMihomo([item]);
 for(const secret of ['secret@value','node.example.invalid','tls.example.invalid'])assert(!safe.includes(secret));
 const {password,...settings}=node;
 assert(manualNodeSettingsSchema.safeParse(settings).success);
 assert.equal(manualNodeEditSchema.parse(settings).password,undefined);
 assert.throws(()=>parseSubscription(input.replace('insecure=0','insecure=invalid')));
 assert.throws(()=>parseSubscription(input.replace('?sni=','?sni=other.invalid&sni=')));
 const raw = Buffer.from(input.replace('insecure=0','insecure=1')).toString('base64');
 const remote = parseSubscription(raw).nodes[0];
 const items = [{...item,node:remote}];
 const rendered = renderMihomo(items);
 assert.equal(parse(rendered).proxies[0]['skip-cert-verify'], true);
 assert.deepEqual({...parseSubscription(rendered).nodes[0],name:remote.name},remote);
 assert.equal(parse(renderRedactedMihomo(items)).proxies[0]['skip-cert-verify'],true);
 assert.equal(JSON.parse(renderSingBox(items)).outbounds.find((n: {type: string})=>n.type==='anytls').tls.insecure,true);
 assert.match(renderSurge(items),/anytls,.*skip-cert-verify=true/);
});

test('AnyTLS managed padding bounds library frame allocations',async()=>{
 const {nodeProvisionSchema}=await import('@palsproxy/contracts');
 const input={name:'AnyTLS',settings:{protocol:'anytls',listen:'127.0.0.1',port:443,server:'example.invalid',server_port:443,server_name:'example.invalid',certificate_ref:'main'}};
 for(const scheme of ['','stop=0','stop=8\n0=30-30\n1=100-400,c,500-1000','stop=2\n0=65535-1'])assert(nodeProvisionSchema.safeParse({...input,settings:{...input.settings,padding_scheme:scheme?scheme.split('\n'):[]}}).success);
 for(const scheme of ['stop=-1','stop=129','stop=01','stop=2\nstop=3','0=30-30','stop=2\n0=999999999-999999999','stop=2\n0=65535-65535,1-1','stop=2\n0=0-1','stop=2\n128=1-1','stop=2\n0=1-1\n0=2-2','stop=2\n0=nope'])assert(!nodeProvisionSchema.safeParse({...input,settings:{...input.settings,padding_scheme:scheme.split('\n')}}).success);
});

const extended = {
  name: "Travel", type: "anytls", server: "edge.example.invalid", port: 443, password: "synthetic",
  "client-fingerprint": "chrome", "idle-session-check-interval": 30, "idle-session-timeout": 45,
  "min-idle-session": 0, tfo: false,
};
const uri = "anytls://synthetic@edge.example.invalid?fp=chrome&idle_session_check_interval=30&idle-session-timeout=45&min_idle_session=0&tfo=false&insecure=0&udp=1#Travel";

test("AnyTLS preserves session, TLS and TCP options through import, editing and client output", () => {
  const yaml = JSON.stringify({ proxies: [extended] });
  const [node] = parsePastedSubscription(yaml).nodes;
  assert.equal(node.protocol, "anytls");
  for (const source of [yaml, uri, btoa(uri)])
    assert.deepEqual(parseSubscription(source).nodes, [node]);
  const { password, ...settings } = node;
  assert.deepEqual(manualNodeEditSchema.parse(manualNodeSettingsSchema.parse(settings)), settings);
  const items = [{ source_id: crypto.randomUUID(), node_id: crypto.randomUUID(), node }];
  const text = renderMihomo(items);
  assert.deepEqual({ ...parseSubscription(text).nodes[0], name: node.name }, node);
  for (const output of [text, renderRedactedMihomo(items)]) {
    const proxy = parse(output).proxies[0];
    for (const key of ["client-fingerprint", "idle-session-check-interval", "idle-session-timeout", "min-idle-session", "tfo"] as const)
      assert.equal(proxy[key], extended[key]);
  }
  const outbound = JSON.parse(renderSingBox(items)).outbounds.find((n: { type: string }) => n.type === "anytls");
  assert.deepEqual(outbound.tls.utls, { enabled: true, fingerprint: "chrome" });
  assert.equal(outbound.idle_session_check_interval, "30s");
  assert.equal(outbound.idle_session_timeout, "45s");
  assert.equal(outbound.min_idle_session, 0);
  assert.equal(outbound.tcp_fast_open, false);
  for (const target of ["surge", "surge-mac"] as const)
    assert.equal(incompatibleNodeOption(target, node), undefined);
  const surge = renderSurge(items);
  assert.match(surge, /= anytls, .*tfo=false, skip-cert-verify=false/);
  assert.doesNotMatch(surge, /idle[-_]session|client[-_]fingerprint/);
  assert.deepEqual(parsePastedSubscription(yaml).nodes, [node]);
  const basic = parseSubscription("anytls://synthetic@edge.example.invalid:443?tfo=1").nodes[0];
  assert.match(renderSurge([{ ...items[0], node: basic }]), /tfo=true/);
});

test("AnyTLS rejects ambiguous, invalid and unknown options without relaxing TLS", () => {
  for (const query of ["tfo=yes", "tfo=0&tfo=true", "insecure=false&skip-cert-verify=true",
    "fp=chrome&client-fingerprint=safari", "idle-session-timeout=0", "idle-session-timeout=10s",
    "min-idle-session=-1", "min-idle-session=101", "client-fingerprint=bogus", "network=ws",
    "security=none", "server=other.invalid", "unknown-option=1"])
    assert.throws(() => parseSubscription("anytls://synthetic@edge.example.invalid:443?" + query),
      { code: "source_unsupported_node" });
  for (const extra of [{ "skip-cert-verify": null }, { idle_session_timeout: 1 }, { "idle-session-timeout": 1.5 }])
    assert.throws(() => parseSubscription(JSON.stringify({ proxies: [{ ...extended, ...extra }] })),
      { code: "source_unsupported_node" });
});

test("only explicit paste review isolates rejected entries, never YAML or size errors", () => {
  const mixed = JSON.stringify({
    proxies: [extended, { ...extended, name: "Rejected", "unknown-option": "synthetic" }, { type: "unknown" },
      { type: "http", name: "Bad port", port: "invalid", server: "edge.example.invalid" }],
    "proxy-groups": [{ name: "Japan", type: "select", proxies: ["Travel", "Rejected"] }],
  });
  for (const parse of [parsePastedSubscription, parseSubscription])
    assert.throws(() => parse(mixed), { code: "source_unsupported_node" });
  const review = inspectPastedSubscription(mixed);
  assert.equal(review.nodes.length, 1);
  assert.deepEqual(review.issues, [{ index: 2, protocol: "anytls", field: "unknown-option" },
    { index: 3, field: "type" }, { index: 4, protocol: "http", field: "port" }]);
  assert.equal(review.upstreamGroups?.size ?? 0, 0);
  const list = btoa(["# comment", "unknown://synthetic@edge.example.invalid", uri, "vmess://eA=="].join("\n"));
  const result = inspectPastedSubscription(list);
  assert.equal(result.nodes.length, 1);
  assert.deepEqual(result.issues, [{ index: 1 }, { index: 3, protocol: "vmess" }]);
  assert.throws(() => inspectPastedSubscription("proxies: &a [*a]"), { code: "source_invalid_content" });
  assert.throws(() => inspectPastedSubscription(Array(101).fill(uri).join("\n")), { code: "source_node_limit" });
});
