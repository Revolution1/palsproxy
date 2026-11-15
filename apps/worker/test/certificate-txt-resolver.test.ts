import test from "node:test";
import assert from "node:assert/strict";
import { CertificateTXTResolver } from "../src/adapters/certificate-txt-resolver.ts";
const name = "_acme-challenge.node.example.test", value = "a".repeat(43);
const answer = { name, type: 16, TTL: 120, data: JSON.stringify(value) };
const base = { Status: 0, TC: false, AD: true, CD: false, Question: [{ name, type: 16 }], Answer: [answer] };

test("TXT visibility uses fixed resolver and exact digest with minimum matching TTL", async () => {
  const resolver = new CertificateTXTResolver(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://cloudflare-dns.com/dns-query");
    assert.equal(url.searchParams.get("type"), "TXT");
    assert.equal(url.searchParams.get("name"), name);
    assert.equal(init?.redirect, "manual");
    return Response.json({ ...base, Answer: [answer, { ...answer, TTL: 60 }, { ...answer, TTL: 1, data: '"unrelated"' }] });
  });
  const result = await resolver.observe(name, value);
  assert.equal(result.state, "visible"); assert.equal(result.ttl, 60); assert.equal(result.dnssec_verified, true);
});

test("TXT visibility rejects aliases, mismatched questions, truncation and ambiguous presentation", async () => {
  for (const [patch, expected] of [
    [{ Answer: [] }, "missing"], [{ Status: 3, Answer: [] }, "missing"],
    [{ Answer: [answer, { ...answer, type: 5, data: "elsewhere.example.test" }] }, "alias"],
    [{ Answer: [{ ...answer, type: 39 }] }, "alias"],
    [{ Question: [{ name: "other.example.test", type: 16 }] }, "unavailable"],
    [{ TC: true }, "unavailable"], [{ CD: true }, "unavailable"], [{ Status: 2 }, "unavailable"],
    [{ Answer: [{ ...answer, name: "other.example.test" }] }, "missing"],
    [{ Answer: [{ ...answer, data: value }] }, "missing"],
    [{ Answer: [{ ...answer, data: '"' + value.slice(0, 20) + '" "' + value.slice(20) + '"' }] }, "missing"],
  ] as const) {
    const result = await new CertificateTXTResolver(async () => Response.json({ ...base, ...patch })).observe(name, value);
    assert.equal(result.state, expected); assert.equal(result.ttl, 0);
  }
});

test("TXT visibility bounds bytes, cancels streams and never follows redirect", async () => {
  let cancelled = false;
  const resolver = new CertificateTXTResolver(async () => new Response(new ReadableStream({
    pull(c) { c.enqueue(new Uint8Array(65537)); }, cancel() { cancelled = true; },
  })));
  assert.equal((await resolver.observe(name, value)).state, "unavailable");
  assert.equal(cancelled, true);
  assert.equal((await new CertificateTXTResolver(async () => new Response(null, { status: 302, headers: { location: "https://evil.test/" } })).observe(name, value)).state, "unavailable");
  let calls = 0;
  const controller = new AbortController(); controller.abort();
  const client = new CertificateTXTResolver(async () => { calls++; return Response.json(base); });
  assert.equal((await client.observe(name, value, controller.signal)).state, "unavailable");
  await assert.rejects(client.observe("https://evil.test", value));
  assert.equal(calls, 0);
});
