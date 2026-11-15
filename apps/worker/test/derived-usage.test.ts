import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixtures/certificate-task.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
test("current usage uses indexed sample order, never arrival order or mutable per-member cursors", async (t) => {
  const x = await fixture(t),
    db = x.f.db,
    repo = new AgentUsageRepository(db),
    base = Date.now(),
    at = (n: number) => new Date(base + n).toISOString();
  const b = {
    batch_id: "first",
    node_id: x.node.node_id,
    epoch: "main",
    revision: 1,
    sampled_at: at(-5000),
    members: [{ member_id: x.p.id, upload_bytes: "100", download_bytes: "50" }],
  };
  await repo.receive(x.hash, b, at(0));
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='node_usage_counters'",
      )
      .first("n"),
    0,
  );
  await repo.receive(
    x.hash,
    {
      ...b,
      batch_id: "newer",
      sampled_at: at(-1000),
      members: [
        { member_id: x.p.id, upload_bytes: "150", download_bytes: "60" },
      ],
    },
    at(0),
  );
  await repo.receive(
    x.hash,
    {
      ...b,
      batch_id: "late",
      sampled_at: at(-3000),
      members: [
        { member_id: x.p.id, upload_bytes: "120", download_bytes: "55" },
      ],
    },
    at(0),
  );
  const current = await db
    .prepare(
      "SELECT upload_bytes FROM node_usage_current_counters WHERE machine_id=? AND node_id=? AND epoch=?",
    )
    .bind(x.machine, x.node.node_id, "main")
    .first("upload_bytes");
  assert.equal(current, "150");
  assert.equal(
    await db
      .prepare(
        "SELECT upload_bytes FROM node_usage_delta_observations WHERE machine_id=? AND batch_id='late'",
      )
      .bind(x.machine)
      .first("upload_bytes"),
    "0",
  );
  await assert.rejects(
    () =>
      repo.receive(
        x.hash,
        {
          ...b,
          batch_id: "bad",
          sampled_at: at(-500),
          members: [
            { member_id: x.p.id, upload_bytes: "149", download_bytes: "60" },
          ],
        },
        at(0),
      ),
    { code: "usage_batch_conflict" },
  );
  await db
    .prepare(
      "WITH RECURSIVE n(x) AS(SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<1000) INSERT INTO node_usage_epochs(machine_id,node_id,epoch,revision,created_at) SELECT ?,?,'noise-'||x,1,? FROM n",
    )
    .bind(x.machine, x.node.node_id, at(0))
    .run();
  await db
    .prepare(
      "INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) SELECT machine_id,epoch,node_id,epoch,?,json_set(?,'$.epoch',epoch,'$.batch_id',epoch),?,?,? FROM node_usage_epochs WHERE machine_id=? AND epoch LIKE 'noise-%'",
    )
    .bind(
      "a".repeat(64),
      JSON.stringify(b),
      b.sampled_at,
      at(0),
      "[]",
      x.machine,
    )
    .run();
  const point = await db
    .prepare(
      "SELECT * FROM node_usage_current_counters WHERE machine_id=? AND node_id=? AND epoch=?",
    )
    .bind(x.machine, x.node.node_id, "main")
    .all();
  assert.equal(point.results.length, 1);
  assert.ok(point.meta.rows_read < 100, JSON.stringify(point.meta));
  let reads = 0;
  const tracked = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: Parameters<typeof target.batch>[0]) => {
          const r = await target.batch(statements);
          reads += r.reduce((n, v) => n + v.meta.rows_read, 0);
          return r;
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await new AgentUsageRepository(tracked).receive(
    x.hash,
    {
      ...b,
      batch_id: "after-noise",
      sampled_at: at(0),
      members: [
        { member_id: x.p.id, upload_bytes: "151", download_bytes: "61" },
      ],
    },
    at(0),
  );
  assert.ok(reads < 250, `unrelated epochs scanned: ${reads}`);
  await assert.rejects(
    () =>
      db
        .prepare(
          "UPDATE node_usage_batches SET payload='{}' WHERE batch_id='first'",
        )
        .run(),
    /immutable usage/,
  );
  await assert.rejects(
    () =>
      db
        .prepare("INSERT INTO node_usage_counters VALUES(?,?,?,?,?,?,?)")
        .bind(x.machine, x.node.node_id, "main", x.p.id, at(0), "0", "0")
        .run(),
    /no such table/,
  );
});
