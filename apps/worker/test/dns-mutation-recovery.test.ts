import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDNSMutation,
  reconcileDNSMutation,
} from "../src/domain/dns-mutation-recovery.ts";
import { CloudflareDNS } from "../src/adapters/cloudflare-dns.ts";
const name = "node.example.com";
const a = {
  id: "1".repeat(32),
  version: "old",
  name,
  type: "A",
  content: "192.0.2.1",
  ttl: 300,
  proxied: false,
};
const b = { ...a, id: "2".repeat(32), content: "192.0.2.2" };
const after = {
  name,
  type: "A",
  content: "192.0.2.3",
  ttl: 300,
  proxied: false,
};
const updated = { ...a, ...after, version: "new" };
const proposal = {
  name,
  managed: [a, b],
  changes: [
    { action: "update", before: a, after },
    { action: "delete", before: b },
  ],
};
const read = (rows: unknown, markers = new Set<string>()) =>
  reconcileDNSMutation(proposal, rows, markers);
test("mutation recovery distinguishes complete, partial, old and externally changed state", () => {
  assert.deepEqual(read([updated]), { state: "confirmed", records: [updated] });
  for (const rows of [[a, b], [updated, b], [a], []])
    assert.equal(read(rows).state, "unconfirmed");
  for (const row of [
    { ...updated, content: "192.0.2.9" },
    { ...a, version: "external" },
    { ...updated, proxied: true },
    { ...updated, ttl: 600 },
  ])
    assert.equal(read([row]).state, "conflict");
  assert.equal(
    read([updated, { ...b, version: "external" }]).state,
    "conflict",
  );
  assert.equal(read([updated], new Set([a.id])).state, "conflict");
  assert.equal(read([updated], new Set(["absent"])).state, "conflict");
});
test("untouched records retain full fingerprint and deletion can confirm an empty binding", () => {
  const updateOnly = { ...proposal, changes: [proposal.changes[0]] };
  assert.equal(
    reconcileDNSMutation(updateOnly, [updated, b], new Set()).state,
    "confirmed",
  );
  assert.equal(
    reconcileDNSMutation(
      updateOnly,
      [updated, { ...b, version: "edited" }],
      new Set(),
    ).state,
    "conflict",
  );
  const deletion = {
    name,
    managed: [a, b],
    changes: [a, b].map((before) => ({ action: "delete", before })),
  };
  assert.deepEqual(reconcileDNSMutation(deletion, [], new Set()), {
    state: "confirmed",
    records: [],
  });
  assert.equal(
    reconcileDNSMutation(deletion, [a], new Set()).state,
    "unconfirmed",
  );
});
test("new records require operation markers; unrelated records are preserved", () => {
  const newRecord = {
    ...a,
    id: "3".repeat(32),
    type: "AAAA",
    content: "2001:db8::1",
  };
  const { id: _id, version: _version, ...newAddress } = newRecord;
  const mixed = {
    ...proposal,
    changes: [...proposal.changes, { action: "create", after: newAddress }],
  };
  const recover = (rows: unknown, ids = new Set([newRecord.id])) =>
    reconcileDNSMutation(mixed, rows, ids);
  const txt = { ...b, id: "4".repeat(32), type: "TXT", content: "retained" };
  assert.equal(recover([updated, newRecord, txt]).state, "confirmed");
  assert.equal(
    recover([updated, { ...newRecord, content: "2001:0db8:0:0::1" }]).state,
    "confirmed",
  );
  assert.equal(recover([updated, newRecord], new Set()).state, "conflict");
  assert.equal(recover([updated], new Set()).state, "unconfirmed");
  for (const type of ["CNAME", "NS", "DNAME", "HTTPS", "SVCB"])
    assert.equal(
      recover([updated, newRecord, { ...txt, type }]).state,
      "conflict",
    );
});
test("malformed intents and incomplete snapshots cannot be used for recovery", () => {
  const original = JSON.stringify(proposal);
  for (const bad of [
    { ...proposal, managed: [a, a] },
    { ...proposal, changes: [proposal.changes[0], proposal.changes[0]] },
    {
      ...proposal,
      changes: [{ action: "delete", before: { ...a, version: "wrong" } }],
    },
    {
      ...proposal,
      changes: [
        {
          action: "update",
          before: a,
          after: { ...after, content: a.content },
        },
      ],
    },
    {
      ...proposal,
      changes: [
        {
          action: "update",
          before: a,
          after: { ...after, type: "AAAA", content: "2001:db8::1" },
        },
      ],
    },
    {
      ...proposal,
      changes: [{ action: "create", after: { ...after, content: a.content } }],
    },
    {
      ...proposal,
      changes: [
        { action: "create", after: { ...after, name: "other.example.com" } },
      ],
    },
  ])
    assert.throws(() => parseDNSMutation(bad));
  assert.throws(() => read([updated, updated]));
  assert.throws(() => read([{ ...updated, name: "other.example.com" }]));
  read([updated]);
  assert.equal(JSON.stringify(proposal), original);
});
test("official adapter mutation recovery only reads and validates scope before IO", async () => {
  let requests = 0;
  const provider = new CloudflareDNS(
    {
      token: "fixture",
      zone_id: "a".repeat(32),
      zone_name: "example.com",
      names: [name],
    },
    (async (_input: unknown, init: RequestInit) => {
      requests++;
      assert.equal(init.method, "GET");
      return Response.json({
        success: true,
        result: [updated],
        result_info: {
          page: 1,
          per_page: 100,
          count: 1,
          total_count: 1,
          total_pages: 1,
        },
      });
    }) as typeof fetch,
  );
  const op = crypto.randomUUID();
  assert.equal(
    (await provider.recoverMutation(name, op, proposal)).state,
    "confirmed",
  );
  await assert.rejects(() =>
    provider.recoverMutation(name, op, {
      ...proposal,
      name: "other.example.com",
    }),
  );
  await assert.rejects(() => provider.recoverMutation(name, "bad", proposal));
  await assert.rejects(() =>
    provider.recoverMutation("other.example.com", op, proposal),
  );
  assert.equal(requests, 1);
});
