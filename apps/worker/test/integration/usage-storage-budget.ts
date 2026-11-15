import { StorageRetentionRepository } from "../../src/repositories/storage-retention.ts";
import { MachineUsageRepository } from "../../src/repositories/machine-usage.ts";
import { AgentUsageRepository } from "../../src/repositories/agent-usage.ts";
import { digest } from "../../src/services/setup.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../fixtures/certificate-task.ts";
import { sharedManagedSource } from "../fixtures/managed-record.ts";
import { AgentConfigService } from "../../src/services/agent-configs.ts";
import { MachineTrafficRepository } from "../../src/repositories/machine-traffic.ts";
import { usageSampleOrder } from "../../src/domain/usage-sample-time.ts";

// Optional bounded load acceptance. Local workerd/D1 only, never a cloud or
// Free-plan claim. Receipts are synthetic fixtures, not backdated runtime writes.
test("four-Agent retained history keeps traffic ranges bounded and measures physical receipt storage", async (t) => {
  const x = await fixture(t),
    f = x.f,
    db = f.db,
    now = Math.floor(Date.now() / 1000) * 1000;
  const before = (await db.prepare("SELECT 1").all()).meta.size_after;
  const machines = [x.machine];
  for (let i = 1; i < 4; i++) machines.push(await sharedManagedSource(f));
  const configs = [];
  for (let i = 0; i < machines.length; i++) {
    const machine = machines[i];
    const token = i === 0 ? x.token : "pm_" + String(i).repeat(64);
    if (i > 0)
      await db
        .prepare(
          "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
        )
        .bind(crypto.randomUUID(), machine, await digest(token))
        .run();
    const config = await new AgentConfigService(f.env).read("Bearer " + token),
      current = config.nodes[0],
      node = current.node_id,
      members = current.members;
    assert.equal(
      members.length,
      4,
      "budget workload requires four real grants",
    );
    configs.push({ machine, node, members });
    await db
      .prepare(
        "INSERT INTO node_usage_epochs(machine_id,node_id,epoch,revision,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(
        machine,
        node,
        "history",
        current.revision,
        new Date(now - 31 * 86400000).toISOString(),
      )
      .run();
    const body = {
      batch_id: "seed",
      node_id: node,
      epoch: "history",
      revision: current.revision,
      sampled_at: new Date(now).toISOString(),
      members: members.map((m, index) => ({
        member_id: m.member_id,
        upload_bytes: index === 0 ? "9007199254740993" : "0",
        download_bytes: "0",
      })),
    };
    const seed = await db
      .prepare(
        `WITH RECURSIVE n(x) AS(SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<8928)
 INSERT INTO node_usage_batches(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload)
 SELECT ?,'history-'||x,?,'history',?,json_set(?,'$.batch_id','history-'||x,'$.sampled_at',strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('%d seconds',(x-8929)*300))),strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('%d seconds',(x-8929)*300)),strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('%d seconds',(x-8929)*300)),CASE WHEN x=1 THEN ? ELSE ? END FROM n`,
      )
      .bind(
        machine,
        node,
        "a".repeat(64),
        JSON.stringify(body),
        new Date(now).toISOString(),
        new Date(now).toISOString(),
        new Date(now).toISOString(),
        JSON.stringify(body.members),
        JSON.stringify(
          members.map((m) => ({
            member_id: m.member_id,
            upload_bytes: "0",
            download_bytes: "0",
          })),
        ),
      )
      .run();
    assert.equal(seed.meta.changes, 8928);
  }
  const after = (await db.prepare("SELECT 1").all()).meta.size_after;
  const selected = configs[0],
    from = new Date(now - 3600000).toISOString(),
    to = new Date(now).toISOString();
  const old = await db
    .prepare(
      "SELECT count(*) FROM node_usage_batches WHERE machine_id=? AND node_id=? AND julianday(sampled_at)>=julianday(?) AND julianday(sampled_at)<julianday(?)",
    )
    .bind(selected.machine, selected.node, from, to)
    .all();
  let reads = 0,
    writes = 0;
  const tracked = new Proxy(db, {
    get(target, key) {
      if (key === "batch")
        return async (statements: Parameters<typeof target.batch>[0]) => {
          const r = await target.batch(statements);
          reads += r.reduce((n, v) => n + v.meta.rows_read, 0);
          writes += r.reduce((n, v) => n + v.meta.rows_written, 0);
          return r;
        };
      const v = Reflect.get(target, key);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const response = await new MachineTrafficRepository(tracked).read(
    x.p,
    selected.machine,
    { node_id: selected.node, from, to },
  );
  assert.equal(response.points.length, 12);
  assert.equal(response.points[0].upload_bytes, "0");
  assert.ok(reads < 400, JSON.stringify({ reads }));
  const plan = await db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT payload FROM node_usage_batches WHERE machine_id=? AND node_id=? AND sample_order>=? AND sample_order<? ORDER BY sample_order,batch_id LIMIT 2001",
    )
    .bind(
      selected.machine,
      selected.node,
      usageSampleOrder(from),
      usageSampleOrder(to),
    )
    .all();
  assert.match(
    JSON.stringify(plan.results),
    /node_usage_samples.*sample_order>/,
  );
  const create = (await db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='node_usage_batches'",
    )
    .first<string>("sql"))!;
  const indexes = (
    await db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='node_usage_batches' AND sql IS NOT NULL",
      )
      .all<{ sql: string }>()
  ).results;
  const storage: Record<string, unknown> = {};
  for (const kind of ["rowid", "clustered"]) {
    const name = "budget_" + kind;
    await db
      .prepare(
        create
          .replace("node_usage_batches", name)
          .replace(/\s+WITHOUT ROWID/i, "") +
          (kind === "clustered" ? " WITHOUT ROWID" : ""),
      )
      .run();
    for (let i = 0; i < indexes.length; i++)
      await db
        .prepare(
          indexes[i].sql.replace(
            /CREATE INDEX\s+\S+\s+ON\s+node_usage_batches/i,
            `CREATE INDEX ${name}_${i} ON ${name}`,
          ),
        )
        .run();
    const start = (await db.prepare("SELECT 1").all()).meta.size_after;
    const copy = await db
      .prepare(
        `INSERT INTO ${name}(machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload) SELECT machine_id,batch_id,node_id,epoch,payload_hash,payload,sampled_at,received_at,delta_payload FROM node_usage_batches WHERE machine_id=? LIMIT 2880`,
      )
      .bind(selected.machine)
      .run();
    storage[kind] = {
      rows: copy.meta.changes,
      written: copy.meta.rows_written,
      bytes: copy.meta.size_after - start,
    };
  }
  // Remove comparison-only tables before measuring the production watermark.
  await db.prepare("DROP TABLE budget_rowid").run();
  await db.prepare("DROP TABLE budget_clustered").run();
  const revision = await db
    .prepare(
      "SELECT revision FROM node_usage_epochs WHERE machine_id=? AND node_id=? AND epoch='history'",
    )
    .bind(x.machine, selected.node)
    .first<number>("revision");
  await new AgentUsageRepository(db).receive(
    x.hash,
    {
      batch_id: "after-history",
      node_id: selected.node,
      epoch: "history",
      revision: revision!,
      sampled_at: new Date(now).toISOString(),
      members: selected.members.map((m, index) => ({
        member_id: m.member_id,
        upload_bytes: index === 0 ? "9007199254741003" : "0",
        download_bytes: "0",
      })),
    },
    new Date(now).toISOString(),
  );
  const usage = new MachineUsageRepository(db),
    beforeRetention = await usage.summary(x.p, x.machine, new Date(now));
  assert.equal(beforeRetention.month.upload_bytes, "10");
  await db
    .prepare(
      "UPDATE storage_retention_policy SET budget_bytes=2000000 WHERE id=1",
    )
    .run();
  const retention = await new StorageRetentionRepository(db).run(now);
  assert.equal(retention.compacted, 32);
  assert.ok(retention.after_bytes < retention.before_bytes);
  assert.equal(
    (await new StorageRetentionRepository(db).run(now)).compacted,
    0,
    "duplicate slot must not reclaim a second batch",
  );
  const afterRetention = await usage.summary(x.p, x.machine, new Date(now));
  assert.deepEqual(afterRetention.month, beforeRetention.month);
  assert.equal(
    await db.prepare("SELECT count(*) n FROM node_usage_receipts").first("n"),
    32,
  );
  t.diagnostic(
    JSON.stringify({
      retention,
      scenario:
        "4 Agents x 31 days x 288 receipts/day; actual fixture member grants",
      members: configs.map((c) => c.members.length),
      rows: 4 * 8928,
      history_bytes: after - before,
      old_range_reads: old.meta.rows_read,
      indexed_full_api_reads: reads,
      indexed_full_api_writes: writes,
      points: response.points.length,
      storage,
    }),
  );
});
