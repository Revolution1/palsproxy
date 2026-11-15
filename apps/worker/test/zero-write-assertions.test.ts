import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
test("conditional failing INSERT assertions: zero valid writes, atomic failed rollback", async (t) => {
  const f = await circleFixture(t);
  await f.db
    .prepare(
      "CREATE TABLE assertion_probe(id INTEGER PRIMARY KEY,value INTEGER)",
    )
    .run();
  const s = (sql: string) => f.db.prepare(sql);
  const good = await f.db.batch([
    s("INSERT INTO assertion_probe VALUES(1,1)"),
    s(
      "INSERT INTO auth_transaction_guards(id,ok) SELECT 'prototype',0 WHERE changes()<>1",
    ),
    s(
      "INSERT INTO auth_transaction_guards(id,ok) SELECT 'authority',0 WHERE NOT COALESCE((SELECT EXISTS(SELECT 1 FROM assertion_probe WHERE id=1 AND value=1)),0)",
    ),
  ]);
  assert.equal(good[1].meta.rows_written, 0);
  assert.equal(good[2].meta.rows_written, 0);
  await assert.rejects(
    () =>
      f.db.batch([
        s("UPDATE assertion_probe SET value=7 WHERE id=1"),
        s("UPDATE assertion_probe SET value=3 WHERE id=99"),
        s(
          "INSERT INTO auth_transaction_guards(id,ok) SELECT 'invalid',0 WHERE changes()<>1",
        ),
      ]),
    /CHECK constraint failed/,
  );
  assert.equal(
    await s("SELECT value FROM assertion_probe WHERE id=1").first("value"),
    1,
  );
  await assert.rejects(
    () =>
      s(
        "INSERT INTO auth_transaction_guards(id,ok) SELECT 'null',0 WHERE NOT COALESCE(NULL,0)",
      ).run(),
    /CHECK constraint failed/,
  );
  assert.equal(
    await s("SELECT COUNT(*) n FROM auth_transaction_guards").first("n"),
    0,
  );
});
