import test from "node:test";
import assert from "node:assert/strict";
import { executeSiteDNSCleanup } from "../src/services/site-dns-cleanup.ts";
const record = {
  id: "a".repeat(32),
  name: "node.example.com",
  type: "A",
  content: "8.8.8.8",
  ttl: 300,
  proxied: false,
  version: "original",
} as const;
const task = {
  name: record.name,
  creationId: crypto.randomUUID(),
  cleanupId: crypto.randomUUID(),
  records: [record],
  submitted: false,
};
test("cleanup verifies exact ownership snapshot and recovers ambiguous deletion without repeating it", async () => {
  let writes = 0,
    claims = 0;
  const provider = {
    records: async () => [record],
    submit: async () => {
      writes++;
      assert.equal(claims, 1);
      throw new Error("lost reply");
    },
    recoverMutation: async () => ({
      state: "unconfirmed" as const,
      records: [],
    }),
  };
  assert.equal(
    (
      await executeSiteDNSCleanup(task, provider, async () => {
        claims++;
        return true;
      })
    ).state,
    "unconfirmed",
  );
  await executeSiteDNSCleanup(
    { ...task, submitted: true },
    provider,
    async () => {
      throw new Error("duplicate claim");
    },
  );
  assert.equal(writes, 1);
  const changed = {
    ...provider,
    records: async () => [{ ...record, version: "external change" }],
  };
  assert.equal(
    (
      await executeSiteDNSCleanup(task, changed, async () => {
        throw new Error("must not claim");
      })
    ).state,
    "conflict",
  );
  assert.equal(writes, 1);
});

test("cleanup deletes only surviving original records while recovering the full intent", async () => {
  const missing = { ...record, id: "b".repeat(32), content: "8.8.4.4" };
  let writes = 0;
  const provider: Parameters<typeof executeSiteDNSCleanup>[1] = {
    records: async () => [record],
    submit: async (_name, changes) => {
      writes++;
      assert.deepEqual(changes, [{ action: "delete", before: record }]);
      return {
        state: "accepted",
        ids: { created: [], updated: [], deleted: [record.id] },
      };
    },
    recoverMutation: async (_name, _id, intent) => {
      assert.equal((intent as { changes: unknown[] }).changes.length, 2);
      return { state: "confirmed" as const, records: [] };
    },
  };
  assert.equal(
    (
      await executeSiteDNSCleanup(
        { ...task, records: [record, missing] },
        provider,
        async () => true,
      )
    ).state,
    "confirmed",
  );
  assert.equal(writes, 1);
});
