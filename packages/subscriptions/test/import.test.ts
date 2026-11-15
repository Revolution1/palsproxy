import test from "node:test";
import assert from "node:assert/strict";
import { parseSubscription, SubscriptionParseError } from "../src/import.ts";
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
    trojan.replace("#Test", "&allowInsecure=1#Test"),
    "trojan://secret@edge.example.invalid:443?allowInsecure=1",
    ss.replace("#Test%20SS", "?plugin=unsupported-plugin#Test"),
    "<html>synthetic-secret</html>",
    "proxies: &a [*a]",
    "proxies: []\nproxies: []",
    "proxies:\n - name: n\n   type: trojan\n   server: example.com\n   port: 443\n   password: secret\n   skip-cert-verify: true",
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
    parseSubscription(Array.from({ length: 101 }, () => ss).join("\n")),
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
