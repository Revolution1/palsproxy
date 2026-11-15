import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { circleFixture } from "./fixtures/circle.ts";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("0092 preserves populated operation receipts and permits notices", async (t) => {
  const f = await circleFixture(t, { runtime: true });
  await f.createKey("alice", ["members:read"]);
  const snapshot = () => f.db.prepare("SELECT * FROM operation_receipts ORDER BY id").all();
  const before = await snapshot();
  assert.ok(before.results.length > 0);
  const previous = await readFile(new URL("../../../packages/database/migrations/0092_notice_receipts.sql", import.meta.url), "utf8");
  // Reconstruct the preceding CHECK constraint while preserving populated rows.
  for (const sql of migrationStatements(previous.replace(",'notice'", "")))
    await f.db.prepare(sql).run();
  for (const sql of migrationStatements(previous))
    await f.db.prepare(sql).run();
  assert.deepEqual((await snapshot()).results, before.results);
  await f.db.prepare("INSERT INTO operation_receipts VALUES ('migration-notice','hash','notice','notice-id',NULL,'sealed',1,2)").run();
  assert.ok(await f.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='operation_receipts_expiry'").first());
});
