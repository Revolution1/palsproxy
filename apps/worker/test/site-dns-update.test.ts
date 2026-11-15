import test from "node:test";
import assert from "node:assert/strict";
import { executeSiteDNSUpdate } from "../src/services/site-dns-update.ts";
const record = {
  id: "a".repeat(32),
  name: "node.example.com",
  type: "A",
  content: "8.8.8.8",
  ttl: 300,
  proxied: false,
  version: "original",
};
test("address update persists mutation intent and never repeats an ambiguous write", async () => {
  let writes = 0,
    intent: unknown;
  const task = {
    name: record.name,
    zone_id: "b".repeat(32),
    zone_name: "example.com",
    id: crypto.randomUUID(),
    records: [record],
    ipv4: ["1.1.1.1"],
    ipv6: [],
    submitted: false,
    intent: null,
  };
  const provider = {
    authoritySnapshot: async () => ({
      state: "eligible" as const,
      fingerprint: "authority",
      conflicts: [],
    }),
    records: async () => [record],
    submit: async () => {
      writes++;
      assert.ok(intent);
      throw new Error("lost reply");
    },
    recoverMutation: async () => ({
      state: "unconfirmed" as const,
      records: [],
    }),
  };
  assert.equal(
    (
      await executeSiteDNSUpdate(task, provider, async (value) => {
        intent = value;
        return true;
      })
    ).state,
    "unconfirmed",
  );
  await executeSiteDNSUpdate(
    { ...task, submitted: true, intent },
    provider,
    async () => {
      throw new Error("repeat claim");
    },
  );
  assert.equal(writes, 1);
  const conflict = {
    ...provider,
    records: async () => [{ ...record, content: "9.9.9.9" }],
  };
  assert.equal(
    (
      await executeSiteDNSUpdate(task, conflict, async () => {
        throw new Error("unsafe claim");
      })
    ).state,
    "conflict",
  );
});
