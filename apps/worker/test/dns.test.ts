import test from "node:test";
import assert from "node:assert/strict";
import { DNSResolver } from "../src/adapters/dns.ts";
const base = (type: number) => ({
  Status: 0,
  TC: false,
  AD: false,
  CD: false,
  Question: [{ name: "node.example.invalid.", type }],
});
test("DNS checks keep A/AAAA independent and follow only matching returned aliases", async () => {
  const resolver = new DNSResolver(async (url, options) => {
    const u = new URL(String(url));
    assert.equal(u.origin, "https://cloudflare-dns.com");
    assert.equal(options?.redirect, "manual");
    assert.equal(u.searchParams.get("name"), "node.example.invalid");
    return Response.json(
      u.searchParams.get("type") === "A"
        ? {
            ...base(1),
            Answer: [
              {
                name: "node.example.invalid.",
                type: 5,
                TTL: 20,
                data: "target.example.invalid.",
              },
              {
                name: "target.example.invalid.",
                type: 1,
                TTL: 30,
                data: "192.0.2.1",
              },
            ],
          }
        : { ...base(28), Status: 2 },
    );
  });
  const [a, aaaa] = await resolver.resolve("NODE.example.invalid.");
  assert.equal(a.state, "resolved");
  assert.deepEqual(a.records, [{ address: "192.0.2.1", ttl: 30 }]);
  assert.equal(aaaa.state, "error");
});
test("DNS rejects truncated, mismatched, looping and oversized responses without treating them as empty answers", async () => {
  for (const body of [
    { ...base(1), TC: true },
    { ...base(1), Question: [{ name: "other.invalid", type: 1 }] },
    {
      ...base(1),
      Answer: [
        {
          name: "node.example.invalid.",
          type: 5,
          TTL: 1,
          data: "node.example.invalid.",
        },
      ],
    },
    {
      ...base(1),
      Answer: [{ name: "other.invalid", type: 1, TTL: 1, data: "192.0.2.1" }],
    },
  ]) {
    const results = await new DNSResolver(async () =>
      Response.json(body),
    ).resolve("node.example.invalid");
    assert.equal(results[0].state, "error");
    assert.equal(results[0].error, "invalid_response");
  }
  const huge = await new DNSResolver(
    async () => new Response("x".repeat(65537)),
  ).resolve("node.example.invalid");
  assert.equal(huge[0].state, "error");
  const empty = await new DNSResolver(async (u) =>
    Response.json(
      base(new URL(String(u)).searchParams.get("type") === "A" ? 1 : 28),
    ),
  ).resolve("node.example.invalid");
  assert(empty.every((r) => r.state === "no_records"));
  const missing = await new DNSResolver(async (u) =>
    Response.json({
      ...base(new URL(String(u)).searchParams.get("type") === "A" ? 1 : 28),
      Status: 3,
    }),
  ).resolve("node.example.invalid");
  assert(missing.every((r) => r.state === "nxdomain"));
  await assert.rejects(
    new DNSResolver().resolve("https://example.invalid/path"),
  );
  await assert.rejects(new DNSResolver().resolve("127.0.0.1"));
});

test("DNS normalizes IPv6 duplicates and preserves minimum record TTL without inventing A answers", async () => {
  const result = await new DNSResolver(async (u) => {
    const type = new URL(String(u)).searchParams.get("type") === "A" ? 1 : 28;
    return Response.json({
      ...base(type),
      AD: true,
      Answer:
        type === 1
          ? []
          : [
              {
                name: "node.example.invalid",
                type: 28,
                TTL: 60,
                data: "2001:db8::1",
              },
              {
                name: "node.example.invalid",
                type: 28,
                TTL: 10,
                data: "2001:0db8:0000:0000:0000:0000:0000:0001",
              },
            ],
    });
  }).resolve("node.example.invalid");
  assert.equal(result[0].state, "no_records");
  assert.equal(result[1].state, "resolved");
  assert.equal(result[1].dnssec_verified, true);
  assert.deepEqual(result[1].records, [{ address: "2001:db8::1", ttl: 10 }]);
});
