import { retainedFixture } from "./fixtures/storage-retention.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { StorageRetentionRepository } from "../src/repositories/storage-retention.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import { MachineUsageRepository } from "../src/repositories/machine-usage.ts";
import { MachineTrafficRepository } from "../src/repositories/machine-traffic.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("storage retention management is versioned, role-authorized and discoverable", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  assert.equal(
    (await f.request("/admin/storage-retention", "alice")).status,
    403,
  );
  const response = await f.request("/admin/storage-retention", "owner");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const initial = await response.json(),
    { revision, ...v } = initial.policy;
  assert.equal(initial.policy.budget_bytes, 500000000);
  assert.equal(initial.policy.minimum_days, 8);
  assert.ok(initial.database_bytes > 0);
  const save = (body: unknown, rev = revision) =>
    f.request("/admin/storage-retention", "admin", "PATCH", body, {
      "If-Match": `"${rev}"`,
    });
  assert.equal((await save({ ...v, minimum_days: 7 })).status, 400);
  assert.equal((await save({ ...v, budget_bytes: 1000000000 })).status, 400);
  assert.equal((await save({ ...v, low_percent: 79 })).status, 400);
  assert.equal(
    (await save({ ...v, enabled: false, budget_bytes: 200000000 })).status,
    200,
  );
  assert.equal((await save(v)).status, 409);
  const current = await (
    await f.request("/admin/storage-retention", "owner")
  ).json();
  assert.equal(current.status, "disabled");
  assert.equal(current.policy.revision, revision + 1);
  const spec = await (await f.request("/openapi.json")).json();
  const path = spec.paths["/api/v1/admin/storage-retention"];
  assert.equal("x-required-scope" in path.patch, false);
  assert.ok(path.patch.parameters.some((p: any) => p.name === "If-Match"));
  const key = await f.createKey("owner");
  const p = {
    kind: "key",
    id: f.ids.owner,
    role: "owner",
    key_id: key.key.id,
    hash: await digest(key.token),
  } as Principal;
  const repo = new StorageRetentionRepository(f.db);
  await repo.read(p);
  await f.db
    .prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE id=?")
    .bind(key.key.id)
    .run();
  await assert.rejects(repo.read(p), { code: "forbidden" });
  await assert.rejects(repo.update(p, revision + 1, v));
});

test("pressure compaction preserves heads, current totals and receipt hashes, and marks incomplete curves", async (t) => {
  const x = await retainedFixture(t),
    db = x.f.db,
    repo = new StorageRetentionRepository(db),
    usage = new MachineUsageRepository(db);
  // A non-head sample early in this UTC month must also survive, even if
  // older than the replay window. Monthly summaries must never shrink.
  const early = {
    ...x.current,
    batch_id: "current-month-earlier",
    sampled_at: new Date(
      Date.parse(
        new Date(x.now).toISOString().slice(0, 7) + "-01T00:00:00.000Z",
      ) + 60000,
    ).toISOString(),
  };
  const earlyPayload = JSON.stringify(early);
  await db
    .prepare(
      "INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .bind(
      x.machine,
      early.batch_id,
      early.node_id,
      early.epoch,
      await digest(earlyPayload),
      earlyPayload,
      early.sampled_at,
      early.sampled_at,
      "[]",
    )
    .run();
  const before = await usage.list(x.p, x.machine),
    totals = await usage.summary(x.p, x.machine);
  await assert.rejects(
    () =>
      db
        .prepare(
          "UPDATE node_usage_batches SET payload=NULL,delta_payload=NULL WHERE batch_id='old-0'",
        )
        .run(),
    /immutable usage/,
  );
  let written = 0;
  const tracked = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (
          statements: import("../src/database/port.ts").DatabaseStatement[],
        ) => {
          const rows = await target.batch(statements);
          written += rows.reduce((n, r) => n + r.meta.rows_written, 0);
          return rows;
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const first = await new StorageRetentionRepository(tracked).run(x.now);
  t.diagnostic(JSON.stringify({ first, written }));
  assert.equal(first.compacted, 32);
  assert.ok(written <= 256, JSON.stringify({ written }));
  const second = await repo.run(x.now + 900000);
  assert.equal(second.compacted, 8);
  assert.equal((await repo.run(x.now + 1800000)).compacted, 0);
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_receipts").first("n"),
    40,
  );
  assert.equal(
    await db
      .prepare(
        "SELECT payload IS NOT NULL AS kept FROM node_usage_batches WHERE batch_id='old-40'",
      )
      .first("kept"),
    1,
  );
  assert.equal(
    await db
      .prepare(
        "SELECT payload IS NOT NULL AS kept FROM node_usage_batches WHERE batch_id='current-0'",
      )
      .first("kept"),
    1,
  );
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) n FROM node_usage_batches WHERE batch_id='current-month-earlier'",
      )
      .first("n"),
    1,
  );
  await assert.rejects(
    () =>
      db
        .prepare("DELETE FROM node_usage_batches WHERE batch_id='old-40'")
        .run(),
    /protected usage receipt/,
  );
  assert.deepEqual((await usage.list(x.p, x.machine)).items, before.items);
  const after = await usage.summary(x.p, x.machine);
  assert.deepEqual(after.day, totals.day);
  assert.deepEqual(after.month, totals.month);
  const reused = { ...x.body(0), sampled_at: new Date(x.now).toISOString() };
  await assert.rejects(
    () =>
      new AgentUsageRepository(db).receive(
        x.hash,
        reused,
        new Date(x.now).toISOString(),
      ),
    { code: "usage_batch_conflict" },
  );
  const curve = await new MachineTrafficRepository(db).read(x.p, x.machine, {
    node_id: x.node.node_id,
    from: new Date(x.old).toISOString(),
    to: new Date(x.old + 41 * 300000).toISOString(),
  });
  assert.equal(curve.history_truncated, true);
  assert.ok(curve.history_removed_through);
  assert.equal(curve.points.length, 1);
  assert.equal(curve.points[0].missing_reason, "baseline");
  const concurrent = await Promise.all([
    repo.run(x.now + 2700000),
    repo.run(x.now + 2700000),
  ]);
  assert.equal(
    concurrent.reduce((n, r) => n + r.compacted, 0),
    0,
  );
  const next = {
    ...x.body(40),
    batch_id: "old-after-retention",
    sampled_at: new Date(x.now).toISOString(),
    members: x.body(40).members.map((m, index) => ({
      ...m,
      upload_bytes:
        index === 0
          ? (BigInt(m.upload_bytes) + 20n).toString()
          : m.upload_bytes,
    })),
  };
  await new AgentUsageRepository(db).receive(
    x.hash,
    next,
    new Date(x.now).toISOString(),
  );
  assert.equal(
    (await usage.summary(x.p, x.machine, new Date(x.now))).month.upload_bytes,
    (BigInt(totals.month.upload_bytes) + 20n).toString(),
    "post-retention accounting must use the retained cumulative baseline",
  );
});

test("disabled or newly extended policy cannot authorize compaction with stale work", async (t) => {
  const x = await retainedFixture(t),
    db = x.f.db;
  let revoked = false;
  const intercepted = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (
          statements: import("../src/database/port.ts").DatabaseStatement[],
        ) => {
          if (!revoked) {
            revoked = true;
            await target
              .prepare(
                "UPDATE storage_retention_policy SET enabled=0,revision=revision+1 WHERE id=1",
              )
              .run();
          }
          return target.batch(statements);
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await assert.rejects(
    () => new StorageRetentionRepository(intercepted).run(x.now),
    /CHECK constraint failed/,
  );
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_receipts").first("n"),
    0,
  );
  assert.equal(
    (await new StorageRetentionRepository(db).run(x.now + 900000)).status,
    "disabled",
  );
});

test("physical size hysteresis stops above-protection reclamation and retains extra history below high water", async (t) => {
  const x = await retainedFixture(t),
    db = x.f.db;
  // Duplicate valid-shaped immutable history into independent old epochs so
  // enough reclaimable pages exist to cross the physical low watermark.
  for (let n = 0; n < 5; n++) {
    const epoch = "hysteresis-" + n;
    await db
      .prepare(
        "INSERT INTO node_usage_epochs SELECT machine_id,node_id,?,revision,created_at FROM node_usage_epochs WHERE machine_id=? AND epoch='old'",
      )
      .bind(epoch, x.machine)
      .run();
    await db
      .prepare(
        "INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) SELECT machine_id,?||batch_id,node_id,?,payload_hash,json_set(payload,'$.batch_id',?||batch_id,'$.epoch',?),sampled_at,received_at,delta_payload FROM node_usage_batches WHERE machine_id=? AND epoch='old'",
      )
      .bind(epoch, epoch, epoch, epoch, x.machine)
      .run();
  }
  const initial = (await db.prepare("SELECT 1").all()).meta.size_after,
    budget = Math.ceil(initial / 0.96);
  await db
    .prepare(
      "UPDATE storage_retention_policy SET budget_bytes=?,high_percent=95,low_percent=90 WHERE id=1",
    )
    .bind(budget)
    .run();
  const repo = new StorageRetentionRepository(db);
  let compacted = 0,
    last;
  for (let i = 0; i < 10; i++) {
    last = await repo.run(x.now + i * 900000);
    compacted += last.compacted;
    if (last.status === "idle") break;
  }
  assert.ok(compacted > 0);
  assert.equal(last!.status, "idle");
  assert.ok(last!.after_bytes < initial);
  const remaining = Number(
    await db
      .prepare(
        "SELECT count(*) n FROM node_usage_batches WHERE payload IS NOT NULL",
      )
      .first("n"),
  );
  assert.ok(
    remaining > 7,
    "low watermark must stop before deleting all eligible detail",
  );
  const current = (await db.prepare("SELECT 1").all()).meta.size_after;
  await db
    .prepare("UPDATE storage_retention_policy SET budget_bytes=? WHERE id=1")
    .bind(Math.ceil(current / 0.92))
    .run();
  assert.equal(
    (await repo.run(x.now + 20 * 900000)).compacted,
    0,
    "between low and high stays idle once stopped",
  );
});

test("protected epoch heads do not force an unbounded scan and minimum days can extend protection", async (t) => {
  const x = await retainedFixture(t),
    db = x.f.db,
    repo = new StorageRetentionRepository(db);
  await db
    .prepare("UPDATE storage_retention_policy SET minimum_days=365 WHERE id=1")
    .run();
  assert.equal((await repo.run(x.now)).compacted, 0);
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_receipts").first("n"),
    0,
  );
  // More than one scan page of old epochs, each with a mandatory head.
  await db
    .prepare(
      "WITH RECURSIVE n(x) AS(SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<300) INSERT INTO node_usage_epochs(machine_id,node_id,epoch,revision,created_at) SELECT ?,?,'head-'||x,?,? FROM n",
    )
    .bind(
      x.machine,
      x.node.node_id,
      x.node.revision,
      new Date(x.old).toISOString(),
    )
    .run();
  await db
    .prepare(
      "INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) SELECT e.machine_id,e.epoch,e.node_id,e.epoch,b.payload_hash,json_set(b.payload,'$.epoch',e.epoch,'$.batch_id',e.epoch),b.sampled_at,b.received_at,b.delta_payload FROM node_usage_epochs e JOIN node_usage_batches b ON b.machine_id=e.machine_id AND b.batch_id='old-0' WHERE e.machine_id=? AND e.epoch LIKE 'head-%'",
    )
    .bind(x.machine)
    .run();
  await db
    .prepare("UPDATE storage_retention_policy SET minimum_days=8 WHERE id=1")
    .run();
  const first = await repo.run(x.now + 900000);
  assert.ok(first.compacted <= 32);
  const cursor = await db
    .prepare(
      "SELECT scan_received_at,scan_batch_id FROM storage_retention_state",
    )
    .first();
  assert.ok(cursor!.scan_received_at);
  assert.ok(cursor!.scan_batch_id);
  for (let i = 0; i < 5; i++) await repo.run(x.now + (2 + i) * 900000);
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) n FROM node_usage_batches WHERE epoch LIKE 'head-%'",
      )
      .first("n"),
    300,
  );
});

test("a deployment profile change clamps the effective budget without silently rewriting the saved policy", async (t) => {
  const f = await circleFixture(t);
  f.env.DEPLOYMENT_RESOURCE_PROFILE = "paid";
  const before = await (
    await f.request("/admin/storage-retention", "owner")
  ).json();
  const { revision, ...v } = before.policy;
  assert.equal(
    (
      await f.request(
        "/admin/storage-retention",
        "owner",
        "PATCH",
        { ...v, budget_bytes: 1000000000 },
        { "If-Match": `"${revision}"` },
      )
    ).status,
    200,
  );
  f.env.DEPLOYMENT_RESOURCE_PROFILE = "free";
  const after = await (
    await f.request("/admin/storage-retention", "owner")
  ).json();
  assert.equal(after.policy.budget_bytes, 1000000000);
  assert.equal(after.effective_budget_bytes, 500000000);
  assert.equal(after.maximum_budget_bytes, 500000000);
  assert.equal(
    (
      await f.request(
        "/admin/storage-retention",
        "owner",
        "PATCH",
        { ...v, budget_bytes: 1000000000 },
        { "If-Match": `"${after.policy.revision}"` },
      )
    ).status,
    400,
  );
});

test("a failure after receipt insertion rolls back details and boundaries, while a lost committed reply resumes next slot", async (t) => {
  const failed = await retainedFixture(t),
    db = failed.f.db;
  const interrupted = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (
          statements: import("../src/database/port.ts").DatabaseStatement[],
        ) => {
          const next = [...statements];
          next.splice(
            3,
            0,
            target.prepare(
              "INSERT INTO auth_transaction_guards(id,ok) VALUES('retention-forced-failure',0)",
            ),
          );
          return target.batch(next);
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await assert.rejects(
    () => new StorageRetentionRepository(interrupted).run(failed.now),
    /CHECK constraint failed/,
  );
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_receipts").first("n"),
    0,
  );
  assert.equal(
    await db
      .prepare("SELECT count(*) n FROM usage_history_boundaries")
      .first("n"),
    0,
  );
  assert.equal(
    await db
      .prepare("SELECT count(*) n FROM node_usage_batches WHERE epoch='old'")
      .first("n"),
    41,
  );
  assert.equal(
    (await new StorageRetentionRepository(db).run(failed.now + 900000))
      .compacted,
    32,
  );
  const lost = await retainedFixture(t),
    other = lost.f.db;
  const dropped = new Proxy(other, {
    get(target, key) {
      if (key === "batch")
        return async (
          statements: import("../src/database/port.ts").DatabaseStatement[],
        ) => {
          await target.batch(statements);
          throw new Error("lost retention response");
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  await assert.rejects(
    () => new StorageRetentionRepository(dropped).run(lost.now),
    /lost retention response/,
  );
  assert.equal(
    await other
      .prepare("SELECT count(*) n FROM node_usage_receipts")
      .first("n"),
    32,
  );
  assert.equal(
    await other
      .prepare("SELECT last_compacted_rows FROM storage_retention_state")
      .first("last_compacted_rows"),
    32,
  );
  const repo = new StorageRetentionRepository(other);
  assert.equal((await repo.run(lost.now)).compacted, 0);
  assert.equal((await repo.run(lost.now + 900000)).compacted, 8);
  assert.equal(
    await other
      .prepare("SELECT count(*) n FROM node_usage_receipts")
      .first("n"),
    40,
  );
});

test("changing retention cadence preserves bounded persisted scheduling", async (t) => {
  const { databaseLimitsSchema } = await import("../src/database/config.ts");
  const f = await circleFixture(t),
    repo = new StorageRetentionRepository(f.db);
  const at = Date.parse("2026-11-12T00:01:00Z");
  assert.equal((await repo.run(at)).status, "idle");
  assert.equal((await repo.run(at + 1000)).status, "busy");
  const faster = databaseLimitsSchema.parse({ retention_interval_seconds: 60 });
  assert.equal((await repo.run(at + 61000, 500000000, faster)).status, "idle");
  const slower = databaseLimitsSchema.parse({
    retention_interval_seconds: 1800,
  });
  assert.equal(
    (await repo.run(at + 1800000, 500000000, slower)).status,
    "idle",
  );
  assert.equal(
    await f.db
      .prepare("SELECT last_run_slot FROM storage_retention_state WHERE id=1")
      .first("last_run_slot"),
    Date.parse("2026-11-12T00:30:00Z"),
  );
});
