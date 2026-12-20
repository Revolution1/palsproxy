import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { sharedManagedSource } from "./fixtures/managed-record.ts";
import { digest } from "../src/services/setup.ts";

test("managed traffic follows source access, hides other members and server quota", async (t) => {
  const f = await circleFixture(t),
    id = await sharedManagedSource(f);
  await f.db
    .prepare(
      "UPDATE machines SET record=json_set(record,'$.monthly_traffic_gb',10,'$.reset_day',15) WHERE id=?",
    )
    .bind(id)
    .run();
  const token = "pm_" + "d".repeat(64);
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, await digest(token))
    .run();
  const node = (
    await (await f.request("/machines/" + id + "/nodes", "alice")).json()
  ).items[0];
  const report = await f.request(
    "/agent/usage",
    "unknown",
    "POST",
    {
      batch_id: "traffic-test",
      node_id: node.node_id,
      revision: node.revision,
      epoch: "traffic",
      sampled_at: new Date().toISOString(),
      members: node.member_ids.map((member_id: string) => ({
        member_id,
        upload_bytes: member_id === f.ids.alice ? "100" : "30",
        download_bytes: "5",
      })),
    },
    { Authorization: "Bearer " + token },
  );
  assert.equal(report.status, 200);
  const read = async (key: string, user: string) => {
    const res = await f.request("/traffic?" + key + "=" + id, user);
    assert.equal(res.status, 200);
    return (await res.json()).items[0];
  };
  const owner = await read("source_id", "alice");
  assert.equal(owner.active, node.member_ids.length);
  assert.equal(owner.quota.reset_day, 15);
  assert.equal(
    owner.quota.used,
    String(105 + 35 * (node.member_ids.length - 1)),
  );
  const card = await read("source_ids", "alice");
  assert.deepEqual(card.rows, []);
  assert.deepEqual(card.month, owner.month);
  const shared = await read("source_id", "bob");
  assert.equal(shared.quota, null);
  assert.ok(
    shared.rows.every((r: { member: string }) => r.member === f.ids.bob),
  );
  assert.equal(
    shared.month.up,
    node.member_ids.includes(f.ids.bob) ? "30" : "0",
  );
  assert.equal(
    (await f.request("/traffic?machine_id=" + id, "bob")).status,
    404,
  );
  await f.db
    .prepare(
      "UPDATE machines SET record=json_set(record,'$.billing_direction','both','$.reset_day',1) WHERE id=?",
    )
    .bind(id)
    .run();
  const plan = async () => (await read("machine_ids", "alice")).quota;
  const before = await plan();
  assert.equal(BigInt(before.used), BigInt(owner.quota.used) * 2n);
  const calibrate = (
    revision: number,
    used_bytes: string | null,
    user = "alice",
    period_start = before.period_start,
  ) =>
    f.request(
      "/machines/" + id + "/traffic-calibration",
      user,
      "PUT",
      { period_start, used_bytes },
      { "If-Match": '"' + revision + '"' },
    );
  assert.equal(await read("machine_ids", "bob"), undefined);
  assert.equal((await calibrate(before.revision, "1", "bob")).status, 404);
  assert.equal((await calibrate(before.revision, "-1")).status, 400);
  assert.equal(
    (await calibrate(before.revision, "0", "alice", "2020-01-01T00:00:00.000Z"))
      .status,
    409,
  );
  assert.equal((await calibrate(before.revision, "3750000000")).status, 200);
  assert.equal((await calibrate(before.revision, "0")).status, 409);
  assert.equal((await read("source_ids", "bob")).quota, null);
  const calibrated = await read("source_id", "alice");
  assert.equal(calibrated.quota.used, "3750000000");
  assert.deepEqual(calibrated.month, owner.month);
  const next = {
    batch_id: "traffic-after-calibration",
    node_id: node.node_id,
    revision: node.revision,
    epoch: "traffic",
    sampled_at: new Date().toISOString(),
    members: node.member_ids.map((member_id: string) => ({
      member_id,
      upload_bytes: member_id === f.ids.alice ? "1000000100" : "30",
      download_bytes: "5",
    })),
  };
  for (let i = 0; i < 2; i++) {
    const res = await f.request("/agent/usage", "unknown", "POST", next, {
      Authorization: "Bearer " + token,
    });
    assert.equal(res.status, 200);
  }
  const increased = await plan();
  assert.equal(increased.used, "5750000000");
  assert.equal((await calibrate(increased.revision, "0")).status, 200);
  const zero = await plan();
  assert.equal(zero.used, "0");
  assert.equal((await calibrate(zero.revision, "12000000000")).status, 200);
  const over = await plan();
  assert.equal(over.used, "12000000000");
  // Simulate a boundary crossing without changing receipt timestamps.
  await f.db
    .prepare(
      "UPDATE machine_traffic_calibrations SET period_start='2020-01-01T00:00:00.000Z' WHERE machine_id=?",
    )
    .bind(id)
    .run();
  assert.equal((await plan()).calibrated_at, null);
  assert.equal((await calibrate(over.revision, "1")).status, 200);
  assert.equal((await calibrate((await plan()).revision, null)).status, 200);
  assert.equal(BigInt((await plan()).used), BigInt(before.used) + 2000000000n);
  await f.db
    .prepare("UPDATE sources SET visibility='private' WHERE id=?")
    .bind(id)
    .run();
  assert.equal(await read("source_ids", "bob"), undefined);
});
