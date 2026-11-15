import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { identityDatabase } from "../fixtures/identity-database.ts";
// SQL foundation only. HTTP/PostgREST and Workers are separate acceptance steps.
test(
  "isolated RPC SQL preserves atomic admission, receipts, revocation and exact counters",
  { timeout: 120000 },
  async (t) => {
    const f = await identityDatabase(t, "postgres"),
      db = f.env.PG!,
      schema = db.options.schema;
    const sql = (
      await readFile(
        new URL("../fixtures/supabase-rpc.sql", import.meta.url),
        "utf8",
      )
    ).replaceAll("__SCHEMA__", '"' + schema + '"');
    await db.transaction((tx) => tx.query(sql));
    const permission = await db.read((tx) =>
      tx.first<{
        anon: boolean;
        authenticated: boolean;
        service_role: boolean;
      }>(
        `SELECT has_function_privilege('anon',$1,'EXECUTE') AS anon,has_function_privilege('authenticated',$1,'EXECUTE') AS authenticated,has_function_privilege('service_role',$1,'EXECUTE') AS service_role`,
        [schema + ".accept_report(text,text,text,boolean)"],
      ),
    );
    assert.deepEqual(permission, {
      anon: false,
      authenticated: false,
      service_role: true,
    });
    const run = (
      operation: string,
      hash: string,
      delta: string,
      fail = false,
    ) =>
      f.scoped((env) =>
        env.PG!.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE service_role");
          return (await tx.first<{
            result: { operation_id: string; total: string; isolation: string };
          }>(`SELECT "${schema}".accept_report($1,$2,$3,$4) AS result`, [
            operation,
            hash,
            delta,
            fail,
          ]))!.result;
        }),
      );
    const op = "rpc-original-operation",
      hash = "a".repeat(64),
      delta = "9007199254740993";
    const [a, b] = await Promise.all([
      run(op, hash, delta),
      run(op, hash, delta),
    ]);
    assert.deepEqual(a, b);
    assert.equal(a.total, delta);
    assert.equal(a.isolation, "serializable");
    assert.deepEqual(
      await run(op, hash, delta),
      a,
      "Unknown/lost response is recovered using the same operation receipt",
    );
    await assert.rejects(run(op, "b".repeat(64), "3"), { sqlstate: "22023" });
    await assert.rejects(
      run("rpc-rollback-operation", "c".repeat(64), "7", true),
      { sqlstate: "P0001" },
    );
    const state = await db.read((tx) =>
      tx.first<{ total: string; receipts: number }>(
        `SELECT total::TEXT,(SELECT count(*)::int FROM rpc_receipts) AS receipts FROM rpc_state WHERE id=1`,
      ),
    );
    assert.deepEqual(state, { total: delta, receipts: 1 });
    await db.transaction((tx) =>
      tx.query("UPDATE rpc_state SET enabled=false WHERE id=1"),
    );
    await assert.rejects(run(op, hash, delta), { sqlstate: "42501" });
    await assert.rejects(run("rpc-new-after-revoke", "d".repeat(64), "9"), {
      sqlstate: "42501",
    });
    t.diagnostic(
      "SQL-only proof passed; no public function, Data API or Workers claim.",
    );
  },
);
