import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { identityDatabase } from "../fixtures/identity-database.ts";
import { upgradeDatabase } from "../../../../tools/site-database.mjs";
import { execFileSync } from "node:child_process";
import { backupSite, unpackBackup } from "../../../../tools/site-backup.mjs";

test("TLS schema backup, partial commit, RPC-only retry and read-only checks", async (t) => {
  const f = await identityDatabase(t, "postgres", { fromRelease: "0.1.12" });
  const db = f.env.PG,
    fn = await f.installRpc(),
    schema = db.options.schema;
  const path = process.env.PALSPROXY_TEST_POSTGRES_ENV;
  const url = parseEnv(readFileSync(path, "utf8")).DATABASE_URL;
  const ca = readFileSync(join(dirname(path), "supabase-ca.crt"), "utf8");
  const dir = mkdtempSync(join(tmpdir(), "pp-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "stored");
  const events = [];
  let digestBeforeMigration;
  const run = (fail) =>
    upgradeDatabase({
      db,
      fn,
      base: process.cwd(),
      automatic: fail === "automatic",
      report: async (step, digest) => {
        events.push(step);
        if (step === "migrating") {
          assert.match(digest, /^[a-f0-9]{64}$/);
          digestBeforeMigration ??= digest;
        }
        if (fail === step) throw Error("interrupted");
      },
      backup: (rpc) =>
        backupSite(
          {
            url,
            ca,
            schema,
            rpc,
            secret: "b".repeat(64),
            bucket: "synthetic",
            id: crypto.randomUUID(),
            plan: {},
          },
          (op, _, p) => {
            if (op === "put") copyFileSync(p, file);
            else
              copyFileSync(
                fail === "readback"
                  ? join(dirname(path), "supabase-ca.crt")
                  : file,
                p,
              );
          },
        ),
    });
  await db.transaction((tx) =>
    tx.query(
      `CREATE OR REPLACE FUNCTION public."${fn}"(p_action TEXT,p_input JSONB,p_request_id TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE SQL AS $$ SELECT '{}'::jsonb $$`,
    ),
  );
  await assert.rejects(run("automatic"), /manual upgrade/);
  assert.deepEqual(events, []);
  await assert.rejects(run("readback"), /digest mismatch/);
  assert.deepEqual(events.splice(0), ["backup"]);
  await assert.rejects(run("rpc"), /interrupted/);
  assert.deepEqual(events.splice(0), ["backup", "migrating", "rpc"]);
  assert.equal((await f.upgrade()).applied, 0);
  const restored = await unpackBackup(
    file,
    dir,
    "b".repeat(64),
    digestBeforeMigration,
  );
  assert.equal(restored.rpc.marker, "palsproxy identity v1 " + schema);
  const dbURL = new URL(url);
  assert.equal(dbURL.hostname, "127.0.0.1");
  const options = {
    env: {
      PATH: process.env.PATH,
      PGHOST: dbURL.hostname,
      PGPORT: dbURL.port,
      PGUSER: "postgres",
      PGPASSWORD: dbURL.password,
      PGDATABASE: "restore_test",
      PGSSLMODE: "verify-full",
      PGSSLROOTCERT: join(dirname(path), "supabase-ca.crt"),
    },
    stdio: "pipe",
  };
  execFileSync(
    "pg_restore",
    ["-e", "-1", "--no-owner", "-d", "restore_test", join(dir, "schema.dump")],
    options,
  );
  const version = execFileSync("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1"], {
    ...options,
    input:
      restored.rpc.definition +
      ";\nSELECT max(version) FROM " +
      schema +
      ".palsproxy_migrations;\n",
  })
    .toString()
    .trim();
  assert.equal(version, "113");
  await run();
  assert.deepEqual(events.splice(0), [
    "backup",
    "migrating",
    "rpc",
    "checking",
  ]);
  await run();
  assert.deepEqual(events, ["checking"]);
});
