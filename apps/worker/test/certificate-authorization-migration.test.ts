import { createTestWorker } from "./fixtures/miniflare.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./fixtures/migration-statements.ts";

test("0082 preserves populated challenge history and reinstates cleanup and terminal guards", async (t) => {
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
      "CREATE TABLE certificate_dns_preparations(request_id TEXT PRIMARY KEY,receipt_json TEXT)",
    )
    .run();
  await db
    .prepare(
      "CREATE TABLE certificate_txt_operations(request_id TEXT PRIMARY KEY,state TEXT)",
    )
    .run();
  const apply = async (file: string) => {
    for (const sql of migrationStatements(
      await readFile(
        new URL(
          "../../../packages/database/migrations/" + file,
          import.meta.url,
        ),
        "utf8",
      ),
    ))
      await db.prepare(sql).run();
  };
  await apply("0081_certificate_challenge_operations.sql");
  for (const state of [
    "prepared",
    "submitted",
    "accepted",
    "authorization_valid",
  ]) {
    await db
      .prepare("INSERT INTO certificate_dns_preparations VALUES(?,?)")
      .bind(
        state,
        JSON.stringify({ proof: { authorization_state: "pending" } }),
      )
      .run();
    await db
      .prepare("INSERT INTO certificate_txt_operations VALUES(?,'present')")
      .bind(state)
      .run();
    await db
      .prepare(
        "INSERT INTO certificate_challenge_operations(request_id,state,created_at,updated_at) VALUES(?,'prepared',17,19)",
      )
      .bind(state)
      .run();
    if (state !== "prepared")
      await db
        .prepare(
          "UPDATE certificate_challenge_operations SET state='submitted',acceptance_state='submitted' WHERE request_id=?",
        )
        .bind(state)
        .run();
    if (state === "accepted")
      await db
        .prepare(
          "UPDATE certificate_challenge_operations SET state='accepted',acceptance_state='processing' WHERE request_id=?",
        )
        .bind(state)
        .run();
    if (state === "authorization_valid")
      await db
        .prepare(
          "UPDATE certificate_challenge_operations SET state='authorization_valid',authorization_receipt_json='{}' WHERE request_id=?",
        )
        .bind(state)
        .run();
  }
  const before = await db
    .prepare(
      "SELECT * FROM certificate_challenge_operations ORDER BY request_id",
    )
    .all();
  await apply("0082_certificate_authorization_failure.sql");
  const after = await db
    .prepare(
      "SELECT * FROM certificate_challenge_operations ORDER BY request_id",
    )
    .all();
  assert.deepEqual(
    after.results.map(({ failure_receipt_json, ...row }) => row),
    before.results,
  );
  assert.ok(after.results.every((row) => row.failure_receipt_json === null));
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_txt_operations SET state='cleanup_submitting' WHERE request_id='accepted'",
      )
      .run(),
  );
  await db
    .prepare(
      "UPDATE certificate_challenge_operations SET state='authorization_failed',failure_receipt_json='{}' WHERE request_id='accepted'",
    )
    .run();
  await db
    .prepare(
      "UPDATE certificate_txt_operations SET state='cleanup_submitting' WHERE request_id='accepted'",
    )
    .run();
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_challenge_operations SET failure_receipt_json='{\"changed\":true}' WHERE request_id='accepted'",
      )
      .run(),
  );
  await assert.rejects(
    db
      .prepare(
        "UPDATE certificate_challenge_operations SET state='prepared',acceptance_state=NULL,failure_receipt_json=NULL WHERE request_id='accepted'",
      )
      .run(),
  );
  await assert.rejects(
    db
      .prepare(
        "DELETE FROM certificate_challenge_operations WHERE request_id='prepared'",
      )
      .run(),
  );
});
