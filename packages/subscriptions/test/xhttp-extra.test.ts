import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import {
  manualNodeSchema,
  managedNodeSettingsSchema,
  xhttpExtraSchema,
  serverXHTTPExtra,
} from "@palsproxy/contracts";
import { parseSubscription } from "../src/import.ts";
import {
  renderMihomo,
  renderRedactedMihomo,
  RenderError,
} from "../src/render.ts";
const password = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const base = {
  name: "Advanced",
  protocol: "vless",
  server: "node.example.invalid",
  port: 443,
  password,
  sni: "tls.example.invalid",
  network: "xhttp",
  xhttp_mode: "packet-up",
  xhttp_host: "host.example.invalid",
  xhttp_path: "/friends",
};
const extra = {
  headers: { Authorization: "Bearer synthetic-private-header" },
  xPaddingBytes: "200-300",
  xPaddingObfsMode: true,
  xPaddingKey: "padding",
  xPaddingHeader: "X-Pals-Padding",
  xPaddingPlacement: "cookie",
  xPaddingMethod: "tokenish",
  uplinkHTTPMethod: "GET",
  sessionPlacement: "header",
  sessionKey: "X-Pals-Session",
  seqPlacement: "query",
  seqKey: "sequence",
  uplinkDataPlacement: "header",
  uplinkDataKey: "X-Pals-Data",
  uplinkChunkSize: 512,
  noGRPCHeader: true,
  scMaxEachPostBytes: 2048,
  scMinPostsIntervalMs: "1-2",
  xmux: {
    maxConcurrency: 2,
    maxConnections: 0,
    cMaxReuseTimes: "10-20",
    hMaxRequestTimes: 100,
    hMaxReusableSecs: "60-120",
    hKeepAlivePeriod: -1,
  },
};
const entry = (value: unknown) => ({
  source_id: crypto.randomUUID(),
  node_id: crypto.randomUUID(),
  node: manualNodeSchema.parse(value),
});
const proxy = (value: unknown) =>
  parse(renderMihomo([entry(value)])).proxies[0];

test("XHTTP extra URI and VMess imports preserve typed settings without accepting unknown executable or TLS options", () => {
  for (const protocol of ["trojan", "vless", "vmess"]) {
    const wire = {
      v: "2",
      add: base.server,
      port: "443",
      id: password,
      aid: "0",
      net: "xhttp",
      tls: "tls",
      mode: "packet-up",
      extra: JSON.stringify(extra),
    };
    const uri =
      protocol === "vmess"
        ? "vmess://" + btoa(JSON.stringify(wire))
        : `${protocol}://${password}@${base.server}:443?security=tls&type=xhttp&mode=packet-up&extra=${encodeURIComponent(JSON.stringify(extra))}`;
    assert.deepEqual(
      (parseSubscription(uri).nodes[0] as any).xhttp_extra,
      extra,
    );
    for (const invalid of [
      { arbitrary: true },
      { headers: { Host: "override.invalid" } },
      {
        downloadSettings: {
          address: base.server,
          port: 443,
          network: "xhttp",
          security: "tls",
          tlsSettings: { allowInsecure: true },
        },
      },
    ]) {
      const bad =
        protocol === "vmess"
          ? "vmess://" + btoa(JSON.stringify({ ...wire, extra: invalid }))
          : uri.replace(
              encodeURIComponent(JSON.stringify(extra)),
              encodeURIComponent(JSON.stringify(invalid)),
            );
      assert.throws(() => parseSubscription(bad));
    }
  }
});

test("Mihomo flat XHTTP fields and connection reuse round trip and server-only controls never reach clients or previews", () => {
  const server = {
    noSSEHeader: true,
    scMaxBufferedPosts: 30,
    scStreamUpServerSecs: "20-30",
    serverMaxHeaderBytes: 65536,
  };
  const wire = proxy({ ...base, xhttp_extra: { ...extra, ...server } }),
    opts = wire["xhttp-opts"];
  assert.deepEqual(opts, {
    path: "/friends/",
    host: "host.example.invalid",
    mode: "packet-up",
    headers: extra.headers,
    "x-padding-bytes": "200-300",
    "x-padding-obfs-mode": true,
    "x-padding-key": "padding",
    "x-padding-header": "X-Pals-Padding",
    "x-padding-placement": "cookie",
    "x-padding-method": "tokenish",
    "uplink-http-method": "GET",
    "session-placement": "header",
    "session-key": "X-Pals-Session",
    "seq-placement": "query",
    "seq-key": "sequence",
    "uplink-data-placement": "header",
    "uplink-data-key": "X-Pals-Data",
    "uplink-chunk-size": "512",
    "no-grpc-header": true,
    "sc-max-each-post-bytes": "2048",
    "sc-min-posts-interval-ms": "1-2",
    "reuse-settings": {
      "max-concurrency": "2",
      "max-connections": "0",
      "c-max-reuse-times": "10-20",
      "h-max-request-times": "100",
      "h-max-reusable-secs": "60-120",
      "h-keep-alive-period": -1,
    },
  });
  const imported = (
    parseSubscription(stringify({ proxies: [wire] })).nodes[0] as any
  ).xhttp_extra;
  assert.deepEqual(imported, {
    ...extra,
    uplinkChunkSize: "512",
    scMaxEachPostBytes: "2048",
    xmux: {
      ...extra.xmux,
      maxConcurrency: "2",
      maxConnections: "0",
      hMaxRequestTimes: "100",
    },
  });
  const projected = serverXHTTPExtra({ ...extra, ...server } as any)!;
  assert.equal(projected.headers, undefined);
  assert.equal(projected.xmux, undefined);
  assert.equal(projected.noGRPCHeader, undefined);
  assert.equal(projected.scMinPostsIntervalMs, undefined);
  assert.equal(projected.noSSEHeader, true);
  const preview = renderRedactedMihomo([
    entry({ ...base, xhttp_extra: extra }),
  ]);
  for (const text of [
    "synthetic-private-header",
    "X-Pals-Session",
    "host.example.invalid",
    "/friends",
  ])
    assert(!preview.includes(text));
});

test("XHTTP extra validates modes, field presence, ranges, sizes and transport ownership", () => {
  const settings = {
    protocol: "vless",
    listen: "127.0.0.1",
    port: 8443,
    server: base.server,
    server_port: 443,
    server_name: base.sni,
    certificate_ref: "main",
    network: "xhttp",
    xhttp_mode: "packet-up",
  };
  for (const invalid of [
    null,
    [],
    { unknown: 1 },
    { headers: { Host: "x" } },
    { headers: { authorization: "a", Authorization: "b" } },
    { headers: { Authorization: "line\r\nbreak" } },
    { headers: { Authorization: "x".repeat(2049) } },
    { xPaddingBytes: "0-20" },
    { xPaddingBytes: "20-10" },
    { xPaddingBytes: "01-20" },
    { xPaddingBytes: 65537 },
    { uplinkChunkSize: 63 },
    { sessionKey: "" },
    { xmux: { maxConcurrency: 2, maxConnections: 1 } },
    { scMaxBufferedPosts: null },
    { serverMaxHeaderBytes: 1023 },
    { downloadSettings: { network: "xhttp", port: 443 } },
    {
      downloadSettings: {
        network: "xhttp",
        address: base.server,
        port: 443,
        security: "reality",
      },
    },
  ]) {
    assert(
      !manualNodeSchema.safeParse({ ...base, xhttp_extra: invalid }).success,
      JSON.stringify(invalid),
    );
    assert(
      !managedNodeSettingsSchema.safeParse({
        ...settings,
        xhttp_extra: invalid,
      }).success,
    );
  }
  const large = {
    headers: Object.fromEntries(
      Array.from({ length: 32 }, (_, i) => ["X-" + i, "a".repeat(2048)]),
    ),
  };
  assert(!xhttpExtraSchema.safeParse(large).success);
  for (const mode of ["auto", "stream-one", "stream-up"])
    for (const e of [
      { uplinkHTTPMethod: "GET" },
      { uplinkDataPlacement: "header" },
      { uplinkDataPlacement: "cookie" },
    ])
      assert(
        !manualNodeSchema.safeParse({
          ...base,
          xhttp_mode: mode,
          xhttp_extra: e,
        }).success,
      );
  for (const network of ["tcp", "ws", "grpc", "h2", "httpupgrade"])
    assert(
      !manualNodeSchema.safeParse({
        ...base,
        network,
        xhttp_path: undefined,
        xhttp_host: undefined,
        xhttp_mode: undefined,
        xhttp_extra: {},
      }).success,
    );
  assert(manualNodeSchema.safeParse({ ...base, xhttp_extra: {} }).success);
});

test("independent Xray download resets inherited Mihomo path, Host, headers, reuse and TLS", () => {
  const wire = proxy({
    ...base,
    xhttp_extra: {
      headers: extra.headers,
      xmux: { maxConcurrency: 2 },
      downloadSettings: {
        address: "down.example.invalid",
        port: 8080,
        network: "xhttp",
      },
    },
  });
  assert.deepEqual(wire["xhttp-opts"]["download-settings"], {
    server: "down.example.invalid",
    port: 8080,
    tls: false,
    servername: "",
    alpn: [],
    "client-fingerprint": "",
    "skip-cert-verify": false,
    path: "/",
    host: "",
    headers: {},
    "reuse-settings": {},
  });
  const secure = proxy({
    ...base,
    xhttp_extra: {
      downloadSettings: {
        address: "down.example.invalid",
        port: 443,
        network: "xhttp",
        security: "tls",
      },
    },
  })["xhttp-opts"]["download-settings"];
  assert.equal(secure.tls, true);
  assert.equal(secure.servername, "down.example.invalid");
  assert.deepEqual(secure.alpn, ["h2"]);
  const explicit = proxy({
    ...base,
    xhttp_extra: {
      downloadSettings: {
        address: "down.example.invalid",
        port: 443,
        network: "xhttp",
        security: "tls",
        tlsSettings: {
          serverName: "download-sni.example.invalid",
          alpn: ["http/1.1"],
          fingerprint: "chrome",
        },
        xhttpSettings: {
          host: "download-host.example.invalid",
          path: "/download",
          headers: { Authorization: "independent-secret" },
          xmux: { maxConnections: 1 },
        },
      },
    },
  })["xhttp-opts"]["download-settings"];
  assert.equal(explicit.servername, "download-sni.example.invalid");
  assert.deepEqual(explicit.alpn, ["http/1.1"]);
  assert.equal(explicit.path, "/download");
  assert.equal(explicit.host, "download-host.example.invalid");
  assert.deepEqual(explicit.headers, { Authorization: "independent-secret" });
});

test("Mihomo inherited download is materialized, and unrepresentable independent wire options fail explicitly", () => {
  const node = proxy({
    ...base,
    xhttp_extra: {
      headers: extra.headers,
      xPaddingBytes: 200,
      sessionPlacement: "header",
      sessionKey: "X-Pals-Session",
      xmux: { maxConcurrency: 2 },
    },
  });
  node.alpn = ["http/1.1"];
  node["xhttp-opts"]["download-settings"] = { server: "down.example.invalid" };
  const imported = (
    parseSubscription(stringify({ proxies: [node] })).nodes[0] as any
  ).xhttp_extra;
  assert.equal(imported.downloadSettings.security, "tls");
  assert.deepEqual(imported.downloadSettings.tlsSettings.alpn, ["http/1.1"]);
  assert.equal(imported.downloadSettings.tlsSettings.serverName, base.sni);
  assert.equal(imported.downloadSettings.xhttpSettings.path, "/friends");
  assert.deepEqual(
    imported.downloadSettings.xhttpSettings.extra.headers,
    extra.headers,
  );
  const output = proxy({ ...base, xhttp_extra: imported })["xhttp-opts"][
    "download-settings"
  ];
  assert.equal(output.tls, true);
  assert.deepEqual(output.alpn, ["http/1.1"]);
  assert.equal(output.path, "/friends");
  const down = { address: "down.example.invalid", port: 443, network: "xhttp" };
  assert.throws(
    () =>
      renderMihomo([
        entry({
          ...base,
          xhttp_extra: { sessionPlacement: "header", downloadSettings: down },
        }),
      ]),
    (e: unknown) =>
      e instanceof RenderError && e.code === "mihomo_unsupported_transport",
  );
  assert(
    !manualNodeSchema.safeParse({
      ...base,
      xhttp_mode: "stream-one",
      xhttp_extra: { downloadSettings: down },
    }).success,
  );
});

test('Xray defaults are explicit where Mihomo lacks defaults and incompatible literal paths fail',()=>{
 const opts=proxy({...base,xhttp_extra:{xPaddingObfsMode:true,sessionPlacement:'header',seqPlacement:'query',uplinkDataPlacement:'cookie'}})['xhttp-opts'];
 assert.equal(opts.path,'/friends/');assert.equal(opts['x-padding-key'],'x_padding');assert.equal(opts['x-padding-header'],'X-Padding');assert.equal(opts['x-padding-method'],'repeat-x');assert.equal(opts['x-padding-placement'],'queryInHeader');assert.equal(opts['uplink-data-key'],'x_data');
 const bad=proxy({...base,xhttp_extra:{sessionPlacement:'header',seqPlacement:'query'}});bad['xhttp-opts'].path='/literal';assert.throws(()=>parseSubscription(stringify({proxies:[bad]})));
 assert.throws(()=>renderMihomo([entry({...base,xhttp_path:'/friends?route=1'})]),(e:unknown)=>e instanceof RenderError&&e.code==='mihomo_unsupported_transport');
 assert(!xhttpExtraSchema.safeParse({downloadSettings:{address:base.server,port:443,network:'xhttp',tlsSettings:{serverName:base.server}}}).success);
});
