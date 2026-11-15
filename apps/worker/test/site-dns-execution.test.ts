import test from "node:test";
import assert from "node:assert/strict";
import {
  executeSiteDNSCreation,
  type SiteDNSExecution,
} from "../src/services/site-dns-execution.ts";
const task: SiteDNSExecution = {
  id: crypto.randomUUID(),
  name: "node.example.com",
  zone_id: "a".repeat(32),
  zone_name: "example.com",
  state: "pending",
  ipv4: ["8.8.8.8"],
  ipv6: [],
  intent: null,
};
test("site DNS persists before write and recovers lost replies without resubmission", async () => {
  let writes = 0,
    claims = 0,
    reads = 0,
    intent: unknown;
  const provider = {
    authoritySnapshot: async () => ({
      state: "eligible" as const,
      fingerprint: "authority",
      conflicts: [],
    }),
    records: async () => [],
    submit: async () => {
      writes++;
      assert.equal(claims, 1);
      throw new Error("lost reply");
    },
    recoverCreation: async () => {
      reads++;
      return { state: "unconfirmed" as const, records: [] };
    },
  };
  const result = await executeSiteDNSCreation(
    task,
    provider,
    async (value) => {
      claims++;
      intent = value;
      return true;
    },
    async () => true,
  );
  assert.equal(result.state, "unconfirmed");
  assert.equal(writes, 1);
  await executeSiteDNSCreation(
    { ...task, state: "unconfirmed", intent },
    provider,
    async () => {
      throw new Error("must not reclaim");
    },
    async () => true,
  );
  assert.equal(writes, 1);
  assert.equal(reads, 2);
});
test("site DNS refuses a lost claim and rechecks recovery authority", async () => {
  let writes = 0,
    reads = 0;
  const provider = {
    authoritySnapshot: async () => ({
      state: "eligible" as const,
      fingerprint: "authority",
      conflicts: [],
    }),
    records: async () => [],
    submit: async () => {
      writes++;
      return {
        state: "accepted" as const,
        ids: { created: [], updated: [], deleted: [] },
      };
    },
    recoverCreation: async () => {
      reads++;
      return { state: "unconfirmed" as const, records: [] };
    },
  };
  assert.equal(
    (
      await executeSiteDNSCreation(
        task,
        provider,
        async () => false,
        async () => true,
      )
    ).state,
    "superseded",
  );
  assert.equal(writes, 0);
  assert.equal(
    (
      await executeSiteDNSCreation(
        task,
        provider,
        async () => true,
        async () => false,
      )
    ).state,
    "superseded",
  );
  assert.equal(reads, 0);
});
