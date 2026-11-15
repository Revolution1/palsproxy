import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { rpcWorker } from "../fixtures/supabase-rpc-worker.ts";
import { identityDatabase } from "../fixtures/identity-database.ts";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
test(
  "Supabase HTTPS fixed RPC preserves atomicity, isolation, permissions and receipts",
  { timeout: 180000 },
  async (t) => {
    const f = await identityDatabase(t, "postgres"),
      db = f.env.PG!,
      schema = db.options.schema;
    const secrets = parseEnv(
        await readFile(process.env.PALSPROXY_TEST_POSTGRES_ENV!, "utf8"),
      ),
      key = secrets.SUPABASE_SECRET_KEY;
    if (!key?.startsWith("sb_secret_"))
      throw Error("Private Data API Secret key required; value suppressed");
    const project = decodeURIComponent(
      new URL(secrets.DATABASE_URL!).username,
    ).split(".")[1];
    if (!/^[a-z0-9]{20}$/.test(project))
      throw Error("Project reference invalid; value suppressed");
    const origin = "https://" + project + ".supabase.co";
    const require = createRequire(import.meta.url),
      undici = require(
        require.resolve("undici", {
          paths: [dirname(require.resolve("miniflare"))],
        }),
      ),
      proxy = new undici.ProxyAgent("http://127.0.0.1:10808");
    t.after(() => proxy.close());
    const tag = randomBytes(8).toString("hex"),
      fn = "palsproxy_rpc_test_" + tag,
      marker = "palsproxy rpc test " + tag;
    const folder = resolve("work/rpc-test", tag);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const manifest = {
      schema,
      function: fn,
      phase: "prepared",
      cleanup: [] as string[],
    };
    const save = () =>
      writeFile(
        resolve(folder, "resources.json"),
        JSON.stringify(manifest, null, 2) + "\n",
        { mode: 0o600 },
      );
    await save();
    const cleanup = async () => {
      try {
        await db.transaction(async (tx) => {
          const row = await tx.first<{ marker: string | null }>(
            "SELECT obj_description(oid,'pg_proc') AS marker FROM pg_proc WHERE oid=to_regprocedure($1)",
            ["public." + fn + "(text,text,text,boolean)"],
          );
          if (row) {
            assert.equal(
              row.marker,
              marker,
              "Public test RPC ownership marker must match",
            );
            await tx.query(
              `DROP FUNCTION public."${fn}"(text,text,text,boolean)`,
            );
          }
          await tx.query("NOTIFY pgrst, 'reload schema'");
        });
        manifest.cleanup.push("public_function_removed");
      } catch {
        manifest.cleanup.push("public_function_cleanup_pending");
        throw Error(
          "Exact test RPC cleanup pending; private manifest retained",
        );
      } finally {
        await save();
      }
    };
    try {
      const sql = (
        await readFile(
          new URL("../fixtures/supabase-rpc.sql", import.meta.url),
          "utf8",
        )
      ).replaceAll("__SCHEMA__", '"' + schema + '"');
      await db.transaction(async (tx) => {
        await tx.query(sql);
        await tx.query(
          `CREATE FUNCTION public."${fn}"(p_operation_id TEXT,p_request_hash TEXT,p_delta TEXT,p_fail BOOLEAN DEFAULT false) RETURNS JSONB LANGUAGE SQL VOLATILE SECURITY INVOKER SET search_path TO pg_catalog SET default_transaction_isolation TO 'serializable' SET statement_timeout TO '8s' AS $$ SELECT "${schema}".accept_report(p_operation_id,p_request_hash,p_delta,p_fail) $$`,
        );
        await tx.query(
          `REVOKE ALL ON FUNCTION public."${fn}"(TEXT,TEXT,TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated`,
        );
        await tx.query(
          `GRANT EXECUTE ON FUNCTION public."${fn}"(TEXT,TEXT,TEXT,BOOLEAN) TO service_role`,
        );
        await tx.query(
          `COMMENT ON FUNCTION public."${fn}"(TEXT,TEXT,TEXT,BOOLEAN) IS '${marker}'`,
        );
        await tx.query("NOTIFY pgrst, 'reload schema'");
      });
      manifest.phase = "installed";
      await save();
      const url = origin + "/rest/v1/rpc/" + fn;
      const send = async (body: unknown, apiKey: string | undefined = key) => {
        const response = await undici.fetch(url, {
          dispatcher: proxy,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { apikey: apiKey } : {}),
          },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
        const json = (await response.json().catch(() => null)) as Record<
          string,
          unknown
        > | null;
        return {
          status: response.status,
          data: json,
          code: typeof json?.code === "string" ? json.code : undefined,
        };
      };
      const body = {
        p_operation_id: "http-rpc-original-operation",
        p_request_hash: "a".repeat(64),
        p_delta: "9007199254740993",
      };
      // Readiness may retry only the explicit schema-cache-missing response, never an uncertain write.
      let first = await send(body);
      for (let i = 0; first.code === "PGRST202" && i < 12; i++) {
        await pause(1000);
        first = await send(body);
      }
      t.diagnostic(
        "HTTP first response: " +
          JSON.stringify({ status: first.status, code: first.code }),
      );
      assert.equal(first.status, 200, "Data API fixed RPC should succeed");
      assert.equal(first.data?.total, body.p_delta);
      assert.equal(first.data?.isolation, "serializable");
      assert.equal((await send(body, "")).status, 401);
      assert.equal((await send(body, "sb_secret_invalid")).status, 401);
      for (const role of ["anon", "authenticated"])
        await assert.rejects(
          db.transaction(async (tx) => {
            await tx.query("SET LOCAL ROLE " + role);
            await tx.query(`SELECT public."${fn}"($1,$2,$3,false)`, [
              body.p_operation_id,
              body.p_request_hash,
              body.p_delta,
            ]);
          }),
          { sqlstate: "42501" },
        );
      const run = async (input: unknown) => {
        for (let attempt = 0; ; attempt++) {
          const result = await send(input);
          if (!["40001", "40P01"].includes(result.code ?? "") || attempt === 3)
            return result;
        }
      };
      const [a, b] = await Promise.all([run(body), run(body)]);
      assert.equal(a.status, 200);
      assert.equal(b.status, 200);
      assert.deepEqual(a.data, first.data);
      assert.deepEqual(b.data, first.data);
      assert.equal(
        (await run({ ...body, p_request_hash: "b".repeat(64) })).code,
        "22023",
      );
      assert.equal(
        (
          await run({
            ...body,
            p_operation_id: "http-rpc-rollback-operation",
            p_fail: true,
            p_delta: "7",
          })
        ).code,
        "P0001",
      );
      const state = await db.read((tx) =>
        tx.first<{ total: string; receipts: number }>(
          "SELECT total::TEXT,(SELECT count(*)::int FROM rpc_receipts) AS receipts FROM rpc_state WHERE id=1",
        ),
      );
      assert.deepEqual(state, { total: body.p_delta, receipts: 1 });
      await db.transaction((tx) =>
        tx.query("UPDATE rpc_state SET enabled=false WHERE id=1"),
      );
      assert.equal((await run(body)).code, "42501");
      assert.equal(
        (await run({ ...body, p_operation_id: "http-rpc-new-after-revoke" }))
          .code,
        "42501",
      );
      if (process.env.PALSPROXY_TEST_RPC_WORKER === "1") {
        await db.transaction((tx) =>
          tx.query("UPDATE rpc_state SET enabled=true WHERE id=1"),
        );
        const worker = await rpcWorker({
          origin,
          rpc: fn,
          apiKey: key,
          folder,
        });
        try {
          const cloudBody = {
            ...body,
            p_operation_id: "cloud-rpc-original-operation",
            p_delta: "7",
          };
          const sendCloud = async (input: unknown) => {
            for (let attempt = 0; ; attempt++) {
              const result = await worker.request(input);
              if (
                !["40001", "40P01"].includes(result.code ?? "") ||
                attempt === 3
              )
                return result;
            }
          };
          const [a, b] = await Promise.all([
            sendCloud(cloudBody),
            sendCloud(cloudBody),
          ]);
          t.diagnostic(
            "Cloud RPC responses: " +
              JSON.stringify(
                [a, b].map((r) => ({
                  status: r.status,
                  code: r.code,
                  phase: r.data?.phase,
                  error_name: r.data?.error_name,
                  upstreamMs: r.upstreamMs,
                })),
              ),
          );
          assert.equal(a.status, 200);
          assert.equal(b.status, 200);
          assert.deepEqual(a.data, b.data);
          assert.equal(a.data?.total, "9007199254741000");
          assert.equal(a.data?.isolation, "serializable");
          assert.equal(
            (await sendCloud({ ...cloudBody, p_request_hash: "d".repeat(64) }))
              .code,
            "22023",
          );
          assert.equal(
            (
              await sendCloud({
                ...cloudBody,
                p_operation_id: "cloud-rpc-rollback-operation",
                p_fail: true,
              })
            ).code,
            "P0001",
          );
          const state = await db.read((tx) =>
            tx.first<{ total: string; receipts: number }>(
              "SELECT total::TEXT,(SELECT count(*)::int FROM rpc_receipts) AS receipts FROM rpc_state WHERE id=1",
            ),
          );
          assert.deepEqual(state, { total: "9007199254741000", receipts: 2 });
          await db.transaction((tx) =>
            tx.query("UPDATE rpc_state SET enabled=false WHERE id=1"),
          );
          assert.equal((await sendCloud(cloudBody)).code, "42501");
          manifest.phase = "worker_passed";
          await save();
          t.diagnostic(
            "Cloudflare fetch -> Supabase HTTPS fixed RPC passed without Hyperdrive; measured upstream wall milliseconds " +
              a.upstreamMs +
              ". No Free CPU claim.",
          );
        } finally {
          await worker.dispose();
        }
      }
      if (manifest.phase !== "worker_passed") manifest.phase = "http_passed";
      await save();
      t.diagnostic(
        "HTTPS fixed RPC verified; no Hyperdrive. Cloud coverage requires the explicit RPC_WORKER opt-in.",
      );
    } finally {
      await cleanup();
    }
  },
);
