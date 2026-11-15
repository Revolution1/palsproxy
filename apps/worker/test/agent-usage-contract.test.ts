import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { agentUsageBatchSchema, byteCounterSchema, agentUsageAcknowledgementSchema } from "../../../packages/contracts/src/agent-usage.ts";

test("agent usage preserves int64 counters and rejects identity or online fields", async () => {
  const fixture = JSON.parse(await readFile(new URL("../../../packages/contracts/fixtures/agent-usage.json", import.meta.url), "utf8"));
  const batch = agentUsageBatchSchema.parse(fixture);
  assert.equal(BigInt(batch.members[0]!.upload_bytes), 9223372036854775807n);
  for (const value of ["9223372036854775808", "-1", "01", "1.5", "1e3", "", " ", 12]) {
    assert.equal(byteCounterSchema.safeParse(value).success, false);
  }
  for (const changed of [
    { ...batch, machine_id: "another-machine" },
    { ...batch, revision: Number.MAX_SAFE_INTEGER + 1 },
    { ...batch, sampled_at: "2026-10-31T00:00:00.1234567890Z" },
    { ...batch, members: [batch.members[0], batch.members[0]] },
    { ...batch, members: [{ ...batch.members[0], active_ips: 1 }] },
    { ...batch, members: Array.from({ length: 1001 }, (_, i) => ({ ...batch.members[0], member_id: `member-${i}` })) },
  ]) assert.equal(agentUsageBatchSchema.safeParse(changed).success, false);
  assert.equal(agentUsageAcknowledgementSchema.safeParse({ batch_id: "batch", replayed: true }).success, true);
  assert.equal(agentUsageAcknowledgementSchema.safeParse({ accepted: true }).success, false);
});
