import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { ResourceHistoryRepository } from "../src/repositories/resource-history.ts";
import app from "../src/index.ts";
import type { ScheduledController } from "@cloudflare/workers-types";
test("shared bounded retention prunes offline observations but preserves the latest head and boot fence", async (t) => {
  const f = await circleFixture(t),
    machine = crypto.randomUUID(),
    boot = crypto.randomUUID(),
    now = Date.now(),
    at = new Date(now - 86400001).toISOString();
  await f.db
    .prepare(
      "INSERT INTO machines(id,owner_id,name,created_at) VALUES(?,?,?,?)",
    )
    .bind(
      machine,
      f.ids.alice,
      "offline retention",
      new Date(now).toISOString(),
    )
    .run();
  await f.db
    .prepare("INSERT INTO machine_heartbeat_boots VALUES(?,?,1)")
    .bind(machine, boot)
    .run();
  await f.db
    .prepare(
      `WITH RECURSIVE seq(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM seq WHERE x<10006) INSERT INTO machine_heartbeat_journal(machine_id,received_at,generation,sequence,boot_id,payload,presence_payload,presence_summary) SELECT ?,?,1,x,?,json_object('boot_id',?,'sequence',x),json_object('boot_id',?,'sequence',x),'{"online_members":0,"node_counts":[]}' FROM seq ORDER BY x`,
    )
    .bind(machine, at, boot, boot, boot)
    .run();
  const repo = new ResourceHistoryRepository(f.db);
  assert.deepEqual(await repo.prune(now, 10000), { deleted: 10000 });
  assert.equal(
    await f.db
      .prepare("SELECT count(*) n FROM machine_presence_observations")
      .first("n"),
    6,
  );
  assert.deepEqual(await repo.prune(now), { deleted: 5 });
  assert.deepEqual(await repo.prune(now), { deleted: 0 });
  await assert.rejects(repo.prune(NaN));
  await app.scheduled(
    { cron: "4-59/5 * * * *", scheduledTime: now } as ScheduledController,
    f.env,
  );
  assert.equal(
    await f.db
      .prepare(
        "SELECT sequence FROM machine_presence_runtime WHERE machine_id=?",
      )
      .bind(machine)
      .first("sequence"),
    10006,
  );
  assert.equal(
    await f.db
      .prepare("SELECT count(*) n FROM machine_heartbeat_boots")
      .first("n"),
    1,
  );
  await f.db
    .prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?")
    .bind(machine)
    .run();
  assert.deepEqual(await repo.prune(now), { deleted: 1 });
  assert.equal(
    await f.db
      .prepare("SELECT count(*) n FROM machine_presence_observations")
      .first("n"),
    0,
  );
});
