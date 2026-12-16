import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";
import { MachineHeartbeatRepository } from "../src/repositories/machine-heartbeats.ts";
import { ResourceHistoryRepository } from "../src/repositories/resource-history.ts";

test("heartbeat journal uses one canonical model, fences boots and retains an indexed latest observation", async (t) => {
  const f = await circleFixture(t);
  const id = crypto.randomUUID(),
    hash = "b".repeat(64),
    boot = crypto.randomUUID();
  const at = "2026-11-10T00:00:00.000Z";
  const report = {
    boot_id: boot,
    sequence: 7,
    sampled_at: at,
    agent_version: "journal-test",
    applied_revision: 0,
    core_state: "unknown" as const,
  };
  await f.db
    .prepare(
      "INSERT INTO machines(id,owner_id,name,revision,enrollment_state,desired_revision,created_at) VALUES(?,?,?,1,'paired',0,100)",
    )
    .bind(id, f.ids.alice, "Journal")
    .run();
  await f.db
    .prepare(
      "INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)",
    )
    .bind(crypto.randomUUID(), id, hash)
    .run();
  const repo = new MachineHeartbeatRepository(f.db);
  assert.deepEqual(await repo.receive(hash, report, at), {accepted:true});
  assert.deepEqual(await repo.receive(hash, report, at), {accepted:false});
  const concurrent = await Promise.all(
    [9, 9].map((sequence) => repo.receive(hash, { ...report, sequence }, at)),
  );
  assert.equal(concurrent.filter((r) => r.accepted).length, 1);
  const next = { ...report, boot_id: crypto.randomUUID(), sequence: 1 };
  assert.deepEqual(await repo.receive(hash, next, at), { accepted: true });
  assert.deepEqual(await repo.receive(hash, { ...report, sequence: 100 }, at), {
    accepted: false,
  });
  assert.deepEqual(
    await repo.receive(
      hash,
      { ...next, sequence: 2 },
      "2026-11-09T23:59:59.999Z",
    ),
    { accepted: false },
  );
  assert.equal(
    JSON.parse(
      (await f.db
        .prepare("SELECT heartbeat FROM machine_runtime WHERE id=?")
        .bind(id)
        .first("heartbeat")) as string,
    ).boot_id,
    next.boot_id,
  );
  await assert.rejects(
    () =>
      f.db
        .prepare(
          "UPDATE machine_heartbeat_journal SET sequence=100 WHERE machine_id=?",
        )
        .bind(id)
        .run(),
    /immutable heartbeat/,
  );
  await assert.rejects(
    () =>
      f.db
        .prepare("DELETE FROM machine_heartbeat_boots WHERE machine_id=?")
        .bind(id)
        .run(),
    /heartbeat boot tombstone/,
  );
  await assert.rejects(
    () =>
      f.db
        .prepare(
          "DELETE FROM machine_heartbeat_journal WHERE machine_id=? AND generation=2",
        )
        .bind(id)
        .run(),
    /latest heartbeat is retained/,
  );
  // Expiry removes every old sample except the current head, which still fences
  // replay and feeds status after the ordinary 24-hour chart retention window.
  assert.deepEqual(
    await new ResourceHistoryRepository(f.db).prune(Date.parse(at) + 172800000),
    { deleted: 2 },
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM machine_heartbeat_journal")
      .first("n"),
    1,
  );
  assert.deepEqual(await repo.receive(hash, next, at), { accepted: false });
  assert.deepEqual(await repo.receive(hash, { ...report, sequence: 101 }, at), {
    accepted: false,
  });
  // Populate a longer retained range; the head lookup must stay independent of
  // history length, and a narrow chart query must use the composite primary key.
  await f.db
    .prepare(
      `INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload)
 WITH RECURSIVE samples(n) AS (SELECT 2 UNION ALL SELECT n+1 FROM samples WHERE n<302)
 SELECT ?,strftime('%Y-%m-%dT%H:%M:%fZ',?, '+'||n||' seconds'),2,n,?,json_set(?, '$.sequence',n) FROM samples ORDER BY n`,
    )
    .bind(id, at, next.boot_id, JSON.stringify(next))
    .run();
  await assert.rejects(
    () =>
      f.db
        .prepare(
          "INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload) VALUES(?,?,2,303,?,'{}')",
        )
        .bind(id, "2026-11-10T00:06:00.000Z", next.boot_id)
        .run(),
    /CHECK constraint failed/,
  );
  const latest = await f.db
    .prepare("SELECT heartbeat FROM machine_runtime WHERE id=?")
    .bind(id)
    .all();
  assert.equal(
    JSON.parse((latest.results[0] as { heartbeat: string }).heartbeat).sequence,
    302,
  );
  assert.ok(latest.meta.rows_read < 30, JSON.stringify(latest.meta));
  const range = await f.db
    .prepare(
      "SELECT sequence FROM machine_heartbeat_journal WHERE machine_id=? AND received_at>=? AND received_at<? ORDER BY received_at",
    )
    .bind(id, "2026-11-10T00:03:20.000Z", "2026-11-10T00:03:25.000Z")
    .all();
  assert.deepEqual(
    range.results.map((r) => r.sequence),
    [200, 201, 202, 203, 204],
  );
  assert.ok(range.meta.rows_read < 20, JSON.stringify(range.meta));
  const plan = await f.db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT payload FROM machine_heartbeat_journal WHERE machine_id=? ORDER BY received_at DESC,generation DESC,sequence DESC LIMIT 1",
    )
    .bind(id)
    .all();
  assert.match(JSON.stringify(plan.results), /SEARCH.*PRIMARY KEY/);
  await f.db
    .prepare("UPDATE machine_credentials SET revoked_at=100 WHERE token_hash=?")
    .bind(hash)
    .run();
  await assert.rejects(
    () =>
      repo.receive(hash, { ...next, sequence: 303 }, "2026-11-10T00:06:00Z"),
    { code: "authentication_required" },
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM machine_heartbeat_journal")
      .first("n"),
    302,
  );
  // Owning-machine lifecycle cleanup still cascades both observations and boot
  // tombstones; deleting a boot while its machine exists remains forbidden.
  await f.db.prepare("DELETE FROM machines WHERE id=?").bind(id).run();
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM machine_heartbeat_journal")
      .first("n"),
    0,
  );
  assert.equal(
    await f.db
      .prepare("SELECT COUNT(*) n FROM machine_heartbeat_boots")
      .first("n"),
    0,
  );
});

test("compact transaction guards preserve CHECK failures and atomic rollback without a redundant index", async (t) => {
  const f = await circleFixture(t, {
    migrationsThrough: "0129_append_only_heartbeats.sql",
    extraMigrations: ["0145_account_sessions.sql"],
  });
  await f.db
    .prepare("INSERT INTO auth_transaction_guards VALUES('preserved',1)")
    .run();
  const sql = await readFile(
    new URL(
      "../../../packages/database/migrations/0130_compact_transaction_guards.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await f.db.batch(migrationStatements(sql).map((s) => f.db.prepare(s)));
  assert.equal(
    await f.db
      .prepare("SELECT ok FROM auth_transaction_guards WHERE id='preserved'")
      .first("ok"),
    1,
  );
  const before = await f.db
    .prepare("SELECT display_name FROM members ORDER BY id")
    .all();
  await assert.rejects(
    () =>
      f.db.batch([
        f.db
          .prepare(
            "UPDATE members SET display_name='must roll back' WHERE id=?",
          )
          .bind(f.ids.alice),
        f.db.prepare("INSERT INTO auth_transaction_guards VALUES('fails',0)"),
      ]),
    /CHECK constraint failed/,
  );
  assert.deepEqual(
    (await f.db.prepare("SELECT display_name FROM members ORDER BY id").all())
      .results,
    before.results,
  );
  const writes = await f.db.batch([
    f.db.prepare("INSERT INTO auth_transaction_guards VALUES('measured',1)"),
    f.db.prepare("DELETE FROM auth_transaction_guards WHERE id='measured'"),
  ]);
  assert.equal(
    writes.reduce((sum, r) => sum + r.meta.rows_written, 0),
    2,
  );
});
