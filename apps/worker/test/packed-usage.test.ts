import {TrafficRepository} from "../src/repositories/traffic.ts";
import {cycleStart,readTraffic} from "../src/services/traffic.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixtures/certificate-task.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import {
  MachineUsageRepository,
  batchDeltaJSON,
} from "../src/repositories/machine-usage.ts";
test("packed usage stores exact immutable deltas and replays receipts without extra member writes", async (t) => {
  const x = await fixture(t),
    db = x.f.db;
  const now = new Date().toISOString(),
    sample = new Date(Date.parse(now) - 5000).toISOString(),
    big = "9007199254740993";
  const body = {
    batch_id: "old",
    node_id: x.node.node_id,
    epoch: "packed",
    revision: 1,
    sampled_at: sample,
    members: [{ member_id: x.p.id, upload_bytes: big, download_bytes: "3" }],
  };
  await new AgentUsageRepository(db).receive(x.hash, body, now);
  const repo = new AgentUsageRepository(db),
    next = {
      ...body,
      batch_id: "packed-new",
      sampled_at: new Date(Date.parse(now) - 2000).toISOString(),
      members: [
        {
          member_id: x.p.id,
          upload_bytes: (BigInt(big) + 7n).toString(),
          download_bytes: "5",
        },
      ],
    };
  const replies = await Promise.all([
    repo.receive(x.hash, next, now),
    repo.receive(x.hash, next, now),
  ]);
  assert.equal(replies.filter((r) => !r.replayed).length, 1);
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='node_usage_deltas'",
      )
      .first("n"),
    0,
    "new receipt must not add per-member rows",
  );
  const packed = JSON.parse(
    (await db
      .prepare(
        "SELECT delta_payload FROM node_usage_batches WHERE batch_id='packed-new'",
      )
      .first("delta_payload")) as string,
  );
  assert.deepEqual(packed, [
    { member_id: x.p.id, upload_bytes: "7", download_bytes: "2" },
  ]);
  await assert.rejects(
    () =>
      db
        .prepare(
          "UPDATE node_usage_batches SET delta_payload='[]' WHERE batch_id='packed-new'",
        )
        .run(),
    /immutable usage deltas/,
  );
  const summary = await new MachineUsageRepository(db).summary(
    x.p,
    x.machine,
    new Date(now),
  );
  assert.equal(summary.day.upload_bytes, (BigInt(big) + 7n).toString());
  assert.equal(summary.day.batch_count, 2);
  const traffic=await readTraffic(new TrafficRepository(db),x.p,{machine_id:x.machine});
  assert.equal(traffic.items[0].day.up,summary.day.upload_bytes);
  assert.equal(traffic.items[0].rows[0].lifetime?.down,"5");
  assert.equal(traffic.items[0].active,1);
  assert.equal(cycleStart(new Date("2024-03-01"),31),"2024-02-29T00:00:00.000Z");
  const plan = await db
    .prepare(
      `EXPLAIN QUERY PLAN SELECT j.value FROM node_usage_batches b INDEXED BY node_usage_received LEFT JOIN json_each(${batchDeltaJSON}) j ON true WHERE b.machine_id=? AND b.received_at>=? AND b.received_at<=?`,
    )
    .bind(x.machine, now, now)
    .all();
  assert.match(JSON.stringify(plan.results), /node_usage_received/);
  await db
    .prepare("UPDATE machine_credentials SET revoked_at=1 WHERE token_hash=?")
    .bind(x.hash)
    .run();
  await assert.rejects(
    () => repo.receive(x.hash, { ...next, batch_id: "revoked" }, now),
    { code: "authentication_required" },
  );
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_batches").first("n"),
    2,
  );
});
