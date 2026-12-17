import test from "node:test";
import assert from "node:assert/strict";
import { inspectPastedSubscription, parsePastedSubscription, parseSubscription, SubscriptionParseError } from "../src/import.ts";
const ss =
  "ss://" +
  btoa("aes-128-gcm:synthetic:ss-secret") +
  "@edge.example.invalid:443#Test%20SS";
const trojan =
  "trojan://synthetic%40secret@tls.example.invalid:443?sni=tls.example.invalid&alpn=h2%2Chttp%2F1.1#Test";
test("URI, legacy/base64 subscription and Clash YAML normalize to the same strict node contract", () => {
  const a = parseSubscription(ss + "\n" + trojan);
  assert.equal(a.nodes[0].password, "synthetic:ss-secret");
  assert.equal(a.nodes[1].password, "synthetic@secret");
  assert.deepEqual(parseSubscription(btoa(ss + "\n" + trojan)).nodes, a.nodes);
  assert.equal(
    parseSubscription(
      "ss://" +
        btoa("aes-128-gcm:synthetic:ss-secret@edge.example.invalid:443") +
        "#Test%20SS",
    ).nodes[0].server,
    "edge.example.invalid",
  );
  const yaml =
    "proxies:\n - name: Test SS\n   type: ss\n   server: edge.example.invalid\n   port: 443\n   cipher: aes-128-gcm\n   password: synthetic:ss-secret\nrules: [MATCH,DIRECT]\n";
  assert.deepEqual(parseSubscription(yaml).nodes, [a.nodes[0]]);
});
test("untrusted formats reject unsupported security/transports, partial input, YAML expansion and oversized content without secrets in errors", () => {
  for (const input of [
    ss + "\nvless://synthetic-secret@edge.example.invalid:443",
    trojan.replace("#Test", "&allowInsecure=1&allowInsecure=0#Test"),
    "trojan://secret@edge.example.invalid:443?allowInsecure=invalid",
    ss.replace("#Test%20SS", "?plugin=unsupported-plugin#Test"),
    "<html>synthetic-secret</html>",
    "proxies: &a [*a]",
    "proxies: []\nproxies: []",
    "proxies:\n - name: n\n   type: trojan\n   server: example.com\n   port: 443\n   password: secret\n   skip-cert-verify: 'true'",
    "x".repeat(262145),
  ]) {
    assert.throws(
      () => parseSubscription(input),
      (error: unknown) =>
        error instanceof SubscriptionParseError &&
        !error.message.includes("secret"),
    );
  }
  assert.throws(() =>
    parseSubscription(Array.from({ length: 501 }, () => ss).join("\n")),
  );
});

test("specified input formats do not fall back while auto-detection retains its existing behavior", () => {
  const yaml =
    "proxies:\n - name: Node\n   type: ss\n   server: edge.example.invalid\n   port: 443\n   cipher: aes-128-gcm\n   password: synthetic-format-secret\n";
  const payloads = { uri: ss, "base64-uri": btoa(ss), clash: yaml } as const;
  for (const [format, payload] of Object.entries(payloads)) {
    assert.equal(parseSubscription(payload).format, format);
    assert.equal(
      parseSubscription(payload, format as keyof typeof payloads).format,
      format,
    );
    for (const other of Object.keys(payloads).filter((f) => f !== format))
      assert.throws(
        () => parseSubscription(payload, other as keyof typeof payloads),
        { code: "source_format_mismatch" },
      );
  }
  assert.equal(
    parseSubscription(
      JSON.stringify({
        proxies: [
          {
            name: "Node",
            type: "ss",
            server: "edge.example.invalid",
            port: 443,
            cipher: "aes-128-gcm",
            password: "synthetic-format-secret",
          },
        ],
      }),
      "clash",
    ).format,
    "clash",
  );
  // This legacy auto-detection behavior is intentionally unchanged; explicitly
  // selecting Base64 URI still rejects Base64-wrapped YAML.
  assert.equal(parseSubscription(btoa(yaml)).format, "clash");
  assert.throws(() => parseSubscription(btoa(yaml), "base64-uri"), {
    code: "source_format_mismatch",
  });
  for (const format of ["uri", "clash", "base64-uri"] as const)
    assert.throws(() => parseSubscription("x".repeat(262145), format), {
      code: "source_response_too_large",
    });
  assert.throws(
    () =>
      parseSubscription(
        ss + "\nvless://synthetic-secret@edge.example.invalid:443",
        "uri",
      ),
    { code: "source_unsupported_node" },
  );
  assert.throws(() => parseSubscription("proxies: &a [*a]", "clash"), {
    code: "source_invalid_content",
  });
  assert.throws(() => parseSubscription(ss, "unknown" as any), {
    code: "source_invalid_content",
  });
});

test("Clash import keeps local group membership and resolves nesting conservatively", () => {
  const result = parseSubscription(`
proxies:
  - name: Fixture
    type: ss
    server: example.invalid
    port: 443
    cipher: aes-128-gcm
    password: synthetic
proxy-groups:
  - {name: Local, proxies: [Fixture]}
  - {name: AI, proxies: [Local, DIRECT]}
  - {name: Missing, proxies: [Fixture, Unknown]}
  - {name: Provider, proxies: [Fixture], use: [Remote]}
  - {name: Cycle1, proxies: [Cycle2]}
  - {name: Cycle2, proxies: [Cycle1, Fixture]}
rules:
  - DOMAIN,AI.EXAMPLE,AI
  - DOMAIN-SUFFIX,blocked.example,REJECT
  - DOMAIN,sub.blocked.example,AI
  - DOMAIN,blocked.example,AI
  - DOMAIN,other.example,AI
  - DOMAIN,rejected.example,REJECT
  - DOMAIN,rejected.example,AI
  - DOMAIN,ignored.example,Provider
  - DOMAIN,not-a-host,AI
  - RULE-SET,external,REJECT
  - DOMAIN,uncertain.example,AI
  - MATCH,Provider
  - DOMAIN,unreachable.example,AI
`, "clash");
  assert.deepEqual(result.upstreamGroups?.get("Fixture"), ["Local", "AI"]);
  assert.deepEqual(result.upstreamRoutes?.get("Fixture"), [{ hostname: "ai.example", purpose: "ai" }, { hostname: "other.example", purpose: "ai" }]);
  assert.equal(result.nodes.length, 1);
});

test("upstream name and type exclusions apply to direct members before expanding nested groups", () => {
  const names = ["香港 HK", "Japan JP", "Taiwan TW", "Local"];
  const proxies = names.map((name, i) => i === 2
    ? { name, type: "ss", server: "example.invalid", port: 8002, cipher: "aes-128-gcm", password: "synthetic" }
    : { name, type: "http", server: "example.invalid", port: 8000 + i });
  const groups = [
    { name: "Region", type: "select", "include-all-proxies": true, filter: "香港|JP|TW", "exclude-filter": "HK", "exclude-type": "SHADOWSOCKS" },
    { name: "AI", type: "select", proxies: ["Region"] },
    { name: "游戏", type: "select", proxies: ["Local"], "include-all": true, filter: "TW", "exclude-type": "http" },
    { name: "Media", type: "select", proxies: ["Region", "Local"], "exclude-type": "Selector" },
    { name: "ChatGPT", type: "select", proxies: ["Local"], "exclude-filter": "Local", "empty-fallback": "Japan JP" },
  ];
  const rules = ["DOMAIN,ai.example,AI", "DOMAIN,game.example,游戏", "DOMAIN,media.example,Media", "MATCH,DIRECT"];
  const read = (extra = {}) => parseSubscription(JSON.stringify({proxies, "proxy-groups": groups, rules, ...extra}), "clash");
  const source = read();
  assert.deepEqual(names.map(name => source.upstreamRoutes?.get(name)?.map(route => route.hostname) ?? []),
    [[], ["ai.example"], ["game.example"], ["media.example"]]);
  assert.ok(source.upstreamGroups?.get("Japan JP")?.includes("ChatGPT"));
  assert.equal(read({ "proxy-providers": { remote: {type:"http"} } }).upstreamRoutes?.has("Taiwan TW"), false);
});

test("unresolved or ambiguous upstream memberships cannot introduce claims through parent groups", () => {
  const proxy = { name: "Node", type: "http", server: "example.invalid", port: 80 };
  const local = {name: "Pool", type: "select", proxies: ["Node"]};
  for (const definitions of [
    [{ ...local, "exclude-filter": "(?i)^hk" }],
    [local, { ...local, use: ["remote"] }],
    [{ ...local, use: ["remote"] }, local],
    [{ ...local, type: "relay" }],
  ]) {
    const result = parseSubscription(JSON.stringify({ proxies: [proxy], "proxy-groups": [
      ...definitions, { name: "AI", type: "select", proxies: ["Pool", "Node"] },
    ], rules: ["DOMAIN,ai.example,AI"] }), "clash");
    assert.equal(result.nodes.length, 1);
    assert.equal(result.upstreamRoutes, undefined);
    assert.equal(result.upstreamGroups, undefined);
  }
});

test("domain suggestions use complete group memberships even after the node label limit", () => {
  const names = ["JP", "US", "HK"];
  const localGroups = Array.from({length: 16}, (_, i) => ({
    name: "Local " + i, type: "select", proxies: ["JP"],
  }));
  const groups = [...localGroups,
    { name: "AI", type: "select", proxies: ["JP", "US"] },
    { name: "ChatGPT", type: "select", proxies: ["HK"] },
  ];
  const result = parseSubscription(JSON.stringify({
    proxies: names.map((name, i) => ({ name, type: "http", server: "example.invalid", port: 8000 + i })),
    "proxy-groups": groups,
    rules: ["DOMAIN,ai.example,AI", "DOMAIN,hk.example,ChatGPT", "MATCH,DIRECT"],
  }), "clash");
  assert.deepEqual(result.upstreamGroups?.get("JP"), localGroups.map(group => group.name));
  assert.deepEqual(names.map(name => result.upstreamRoutes?.get(name)?.map(route => route.hostname)),
    [["ai.example"], ["ai.example"], ["hk.example"]]);
});

test("local paste accepts large rule lists without relaxing remote parsing or node limits", () => {
  const config = [
    "proxies: [{name: Test, type: http, server: edge.example.invalid, port: 443}]",
    "proxy-groups: [{name: AI, type: select, proxies: [Test]}]",
    "rules:",
    "  - DOMAIN,ai.example,AI",
    "  - DOMAIN-SUFFIX,sample.invalid,DIRECT\n".repeat(12000),
  ].join("\n");
  assert.throws(() => parseSubscription(config), { code: "source_response_too_large" });
  const parsed = parsePastedSubscription(config);
  assert.equal(parsed.nodes.length, 1);
  assert.deepEqual(parsed.upstreamGroups?.get("Test"), ["AI"]);
  assert.deepEqual(parsed.upstreamRoutes?.get("Test"), [{ hostname: "ai.example", purpose: "ai" }]);
  assert.throws(() => parsePastedSubscription("a".repeat(4 * 1024 * 1024 + 1)), { code: "source_paste_too_large" });
  assert.throws(() => parsePastedSubscription(Array(501).fill(ss).join("\n")), { code: "source_node_limit" });
  assert.throws(() => parsePastedSubscription("proxies: &a [*a]"), { code: "source_invalid_content" });
});

test("URI and Base64 feeds recognize subscription headers before format and node checks", () => {
  const header = "REMARKS=合成示例\r\nSTATUS=Traffic: 1 / 2\r\n# https://ignored.invalid\r\n\r\n";
  const link = "anytls://synthetic@edge.example.invalid:443?fp=firefox&security=tls&type=tcp&tfo=0&udp=1";
  const text = header + link + "\r\n" + trojan;
  const encoded = Buffer.from(text).toString("base64");
  const expected = parseSubscription(link + "\n" + trojan).nodes;
  for (const [format, input] of [["uri", text], ["base64-uri", encoded]] as const) {
    assert.deepEqual(parseSubscription(input, format), { format, nodes: expected });
    assert.deepEqual(parseSubscription(input), { format, nodes: expected });
    assert.deepEqual(inspectPastedSubscription(input), { format, nodes: expected, issues: [] });
    assert.throws(() => parseSubscription(input, "clash"), { code: "source_format_mismatch" });
  }
  assert.equal(parseSubscription(header + Array(100).fill(link).join("\n")).nodes.length, 100);
  assert.throws(() => inspectPastedSubscription(header + Array(501).fill(link).join("\n")), { code: "source_node_limit" });
  assert.throws(() => parseSubscription(header));
  assert.throws(() => parseSubscription("UNKNOWN=1\n" + link));
  const mixed = text + "\nSTATUS=misplaced\n" + link;
  assert.throws(() => parseSubscription(mixed));
  assert.deepEqual(inspectPastedSubscription(mixed).issues, [{ index: 3 }]);
  assert.equal(parseSubscription("# comment\nproxies: [{name: One, type: http, server: edge.example.invalid, port: 80}]").format, "clash");
});
