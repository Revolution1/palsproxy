import test from "node:test";
import assert from "node:assert/strict";
import { trafficSeries } from "../src/domain/traffic-series.ts";
import type { AgentUsageBatch } from "@palsproxy/contracts";
const sample = (
  time: string,
  bytes: string,
  epoch = "one",
): AgentUsageBatch => ({
  batch_id: "sample",
  node_id: "node",
  epoch,
  revision: 1,
  sampled_at: "2026-11-02T00:" + time + "Z",
  members: [{ member_id: "alice", upload_bytes: bytes, download_bytes: "0" }],
});
test("traffic intervals use sample order, exact counters and nanoseconds; retries do not duplicate points", () => {
  const a = sample("00:00.000000001", "9007199254740993"),
    b = sample("00:30.000000002", "9007199254740999");
  const points = trafficSeries([b, a, { ...b, batch_id: "retry" }]);
  assert.equal(points.length, 2);
  assert.equal(points[0].missing_reason, "baseline");
  assert.equal(points[1].upload_bytes, "6");
  assert.equal(points[1].duration_ns, "30000000001");
  assert.equal(points[1].interval_start, a.sampled_at);
  assert.equal(points[1].download_bytes, "0");
});
test("gaps, runtime resets, incompatible members and conflicting timestamps never invent rates", () => {
  const a = sample("00:00", "10"),
    b = sample("07:00", "20"),
    c = sample("07:30", "30");
  const points = trafficSeries([a, b, c, sample("07:40", "2", "two")]);
  assert.equal(points[1].missing_reason, "gap");
  assert.equal(points[1].upload_bytes, null);
  assert.equal(points[2].upload_bytes, "10");
  assert.equal(points[3].missing_reason, "baseline");
  const conflict = trafficSeries([
    a,
    {
      ...a,
      members: [
        { member_id: "alice", upload_bytes: "11", download_bytes: "0" },
      ],
    },
    b,
  ]);
  assert.equal(conflict[0].missing_reason, "conflict");
  assert.equal(conflict[1].missing_reason, "baseline");
  assert.equal(
    trafficSeries([a, sample("00:30", "9")])[1].missing_reason,
    "counter_regression",
  );
  assert.equal(
    trafficSeries([a, { ...sample("00:30", "12"), members: [] }])[1]
      .missing_reason,
    "conflict",
  );
});

test("default five-minute delivery produces rates while a missed delivery stays a gap", () => {
  const points = trafficSeries([
    sample("00:00", "9007199254740993"),
    sample("05:00", "9007199254741003"),
    sample("11:30", "9007199254741013"),
    sample("18:00.000000001", "9007199254741023"),
  ]);
  assert.equal(points[1].upload_bytes, "10");
  assert.equal(points[1].duration_ns, "300000000000");
  assert.equal(points[2].missing_reason, null);
  assert.equal(points[2].duration_ns, "390000000000");
  assert.equal(points[3].missing_reason, "gap");
});
