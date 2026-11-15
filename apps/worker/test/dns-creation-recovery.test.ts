import test from "node:test";
import assert from "node:assert/strict";
import {
  reconcileDNSCreation,
  dnsOperationComment,
  decodeDNSOwnershipComment,
} from "../src/domain/dns-creation-recovery.ts";
import {
  CloudflareDNS,
  DNSProviderError,
} from "../src/adapters/cloudflare-dns.ts";
const name = "node.example.com",
  operationId = "afc8a08a-3765-4ca6-8f54-924e037a7ab4";
const desired = [
  { name, type: "A", content: "192.0.2.1", ttl: 300, proxied: false },
  { name, type: "AAAA", content: "2001:db8::1", ttl: 300, proxied: false },
];
const records = desired.map((row, i) => ({
  ...row,
  id: String(i + 1).repeat(32),
  version: "v1",
}));
const marked = new Set(records.map((row) => row.id));
test("creation recovery requires exact operation evidence and complete address intent", () => {
  const result = reconcileDNSCreation(desired, records, marked);
  assert.equal(result.state, "confirmed");
  assert.deepEqual(result.records, records);
  assert.equal(
    reconcileDNSCreation(
      desired,
      [records[0], { ...records[1], content: "2001:0db8:0:0:0:0:0:1" }],
      marked,
    ).state,
    "confirmed",
  );
  assert.equal(
    reconcileDNSCreation(desired, [], new Set()).state,
    "unconfirmed",
  );
  assert.equal(
    reconcileDNSCreation(desired, [records[0]], new Set([records[0].id])).state,
    "unconfirmed",
  );
  assert.equal(
    reconcileDNSCreation(desired, records, new Set()).state,
    "conflict",
  );
  for (const update of [
    { content: "192.0.2.9" },
    { ttl: 600 },
    { proxied: true },
    { type: "CNAME", content: "other.example.com" },
  ])
    assert.equal(
      reconcileDNSCreation(
        desired,
        [{ ...records[0], ...update }, records[1]],
        marked,
      ).state,
      "conflict",
    );
  assert.equal(
    reconcileDNSCreation(
      desired,
      [...records, { ...records[0], id: "3".repeat(32) }],
      new Set([...marked, "3".repeat(32)]),
    ).state,
    "conflict",
  );
  assert.equal(
    reconcileDNSCreation(
      desired,
      [
        ...records,
        { ...records[0], id: "4".repeat(32), type: "TXT", content: "keep" },
      ],
      marked,
    ).state,
    "confirmed",
  );
  assert.equal(
    reconcileDNSCreation(
      desired,
      [
        ...records,
        {
          ...records[0],
          id: "4".repeat(32),
          type: "NS",
          content: "ns.example.com",
        },
      ],
      marked,
    ).state,
    "conflict",
  );
  assert.throws(() =>
    reconcileDNSCreation([...desired, desired[0]], records, marked),
  );
  assert.throws(() =>
    reconcileDNSCreation(desired, [records[0], records[0]], marked),
  );
  assert.throws(() =>
    reconcileDNSCreation(
      desired,
      [{ ...records[0], name: "other.example.com" }],
      marked,
    ),
  );
  assert.equal(dnsOperationComment(operationId).length < 100, true);
  assert.throws(() => dnsOperationComment("untrusted-input"));
});
test("lost creation response recovers through a read, never another write or unmarked adoption", async () => {
  let stored: any[] = [],
    writes = 0,
    reads = 0;
  const grant = {
    token: "fixture-not-a-real-token",
    zone_id: "a".repeat(32),
    zone_name: "example.com",
    names: [name],
  };
  const adapter = new CloudflareDNS(grant, (async (
    input: any,
    init: RequestInit,
  ) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/batch")) {
      writes++;
      const body = JSON.parse(String(init.body));
      stored = body.posts.map((row: any, i: number) => ({
        ...row,
        id: String(i + 1).repeat(32),
      }));
      throw Error("lost reply");
    }
    reads++;
    return Response.json({
      success: true,
      result: stored,
      result_info: {
        page: 1,
        per_page: 100,
        count: stored.length,
        total_count: stored.length,
        total_pages: 1,
      },
    });
  }) as typeof fetch);
  const changes = desired.map((after) => ({ action: "create", after }));
  await assert.rejects(
    () => adapter.submit(name, changes),
    (e) => e instanceof DNSProviderError && e.code === "access_denied",
  );
  assert.equal(writes, 0);
  await assert.rejects(
    () => adapter.submit(name, changes, operationId),
    (e) => e instanceof DNSProviderError && e.code === "outcome_unknown",
  );
  assert.equal(writes, 1);
  assert(
    stored.every(
      (row) => row.comment === dnsOperationComment(operationId) && !row.tags,
    ),
  );
  assert.equal(
    (await adapter.recoverCreation(name, operationId, desired)).state,
    "confirmed",
  );
  assert.equal(
    (await adapter.recoverCreation(name, crypto.randomUUID(), desired)).state,
    "conflict",
  );
  stored[0].comment = "operator changed comment";
  assert.equal(
    (await adapter.recoverCreation(name, operationId, desired)).state,
    "conflict",
  );
  const publicRows = await adapter.records(name);
  assert(!JSON.stringify(publicRows).includes("palsproxy:v1"));
  stored = [];
  assert.equal(
    (await adapter.recoverCreation(name, operationId, desired)).state,
    "unconfirmed",
  );
  assert.equal(writes, 1);
  assert.equal(reads, 5);
  await assert.rejects(() =>
    adapter.recoverCreation("else.example.com", operationId, desired),
  );
  assert.equal(reads, 5);
});


test("site DNS comments require exact non-secret ownership identifiers", () => {
  const ownership = { instance: operationId, node: operationId, binding: operationId };
  const compact=dnsOperationComment(operationId, ownership);
  assert.equal(compact.length,99);
  assert.deepEqual(decodeDNSOwnershipComment(compact),{...ownership,op:operationId});
  assert.equal(decodeDNSOwnershipComment(compact+"x"),null);
  assert.equal(decodeDNSOwnershipComment(dnsOperationComment(operationId)),null);
  assert.match(compact,/^palsproxy:v2:[A-Za-z0-9_-]{86}$/);
  assert.equal(Buffer.from(compact.slice(13),"base64url").toString("hex"),operationId.replaceAll("-","").repeat(4));
  assert.equal(dnsOperationComment(operationId), `palsproxy:v1:${operationId}`);
  assert.throws(() => dnsOperationComment(operationId, { ...ownership, node: "user@example.com" }));
  assert.throws(() => dnsOperationComment(operationId, { ...ownership, token: "secret" } as typeof ownership));
  assert.notEqual(dnsOperationComment(operationId, ownership),
    dnsOperationComment(operationId, { ...ownership, instance: "bfc8a08a-3765-4ca6-8f54-924e037a7ab4" }));
});
