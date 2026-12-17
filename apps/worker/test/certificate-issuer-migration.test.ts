import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("0078 preserves populated old orders, binds only unsubmitted records and never guesses an issuer", async (t) => {
  const mf = createTestWorker({
    modules: true,
    script: 'export default {fetch(){return new Response("ok")}}',
    compatibilityDate: "2026-08-06",
    d1Databases: ["DB"],
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "CREATE TABLE certificate_tasks(id TEXT PRIMARY KEY,state TEXT,csr_sha256 TEXT)",
    )
    .run();
  const apply = async (name: string) => {
    for (const sql of migrationStatements(
      await readFile(
        new URL(
          "../../../packages/database/migrations/" + name,
          import.meta.url,
        ),
        "utf8",
      ),
    ))
      await db.prepare(sql).run();
  };
  await apply("0077_certificate_orders.sql");
  for (const id of ["prepared", "submitted"]) {
    await db
      .prepare("INSERT INTO certificate_tasks VALUES(?,'csr_ready',?)")
      .bind(id, "a".repeat(64))
      .run();
    await db
      .prepare(
        "INSERT INTO certificate_orders(request_id,account_url,account_key_sha256,csr_sha256,state,created_at,updated_at) VALUES(?,?,?,?,'prepared',1,1)",
      )
      .bind(
        id,
        "https://acme-staging-v02.api.letsencrypt.org/acme/acct/1",
        "b".repeat(64),
        "a".repeat(64),
      )
      .run();
  }
  await db
    .prepare(
      "UPDATE certificate_orders SET state='submitted',claim_id=? WHERE request_id='submitted'",
    )
    .bind(crypto.randomUUID())
    .run();
  const before = await db
    .prepare("SELECT * FROM certificate_orders ORDER BY request_id")
    .all();
  await apply("0078_certificate_issuer_binding.sql");
  const after = await db
    .prepare("SELECT * FROM certificate_orders ORDER BY request_id")
    .all();
  assert.deepEqual(
    after.results.map(({ issuer_id, issuer_origin, ...row }) => row),
    before.results,
  );
  assert.ok(
    after.results.every(
      (row) => row.issuer_id === null && row.issuer_origin === null,
    ),
  );
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_orders SET state='submitted',claim_id=? WHERE request_id='prepared'",
      )
      .bind(crypto.randomUUID())
      .run(),
  );
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_orders SET issuer_id=?,issuer_origin=? WHERE request_id='submitted'",
      )
      .bind(crypto.randomUUID(), "https://issuer.example.invalid")
      .run(),
  );
  await db
    .prepare(
      "UPDATE certificate_orders SET issuer_id=?,issuer_origin=? WHERE request_id='prepared'",
    )
    .bind(crypto.randomUUID(), "https://issuer.example.invalid")
    .run();
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_orders SET issuer_origin='https://other.example.invalid' WHERE request_id='prepared'",
      )
      .run(),
  );
  // Original factual receipt can still be retained; this does not infer an issuer.
  await db
    .prepare(
      "UPDATE certificate_orders SET state='order_known',order_url='https://acme-staging-v02.api.letsencrypt.org/acme/order/1' WHERE request_id='submitted'",
    )
    .run();
  assert.equal(
    (
      await db
        .prepare(
          "SELECT issuer_id FROM certificate_orders WHERE request_id='submitted'",
        )
        .first()
    )?.issuer_id,
    null,
  );
});
