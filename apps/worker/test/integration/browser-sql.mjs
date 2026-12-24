import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";
import { browserSQL } from "../../../../tools/browser-install.mts";
import { upgradeDatabase } from "../../../../tools/site-database.mjs";
import { postgresDatabase } from "../../src/adapters/postgres-driver.ts";
import { initialize } from "../../src/services/setup.ts";
import { instanceStore } from "../../src/repositories/identity.ts";
import { AuthService } from "../../src/services/auth.ts";
import { SupabaseIdentity } from "../../src/adapters/supabase-identity.ts";
import { identityDatabase } from "../fixtures/identity-database.ts";

test("browser SQL installs an empty project exactly once and binds an active owner", async (t) => {
  const file = process.env.PALSPROXY_TEST_POSTGRES_ENV;
  const url = new URL(parseEnv(readFileSync(file, "utf8")).DATABASE_URL);
  assert.equal(url.hostname, "127.0.0.1");
  const root = join(dirname(file), "supabase-ca.crt");
  const sql =
    process.env.PALSPROXY_TEST_BUILT_SQL === "1"
      ? readFileSync("apps/web/dist/install/palsproxy.sql", "utf8")
      : browserSQL();
  if (process.env.PALSPROXY_TEST_BUILT_SQL === "1")
    assert.ok(
      sql === browserSQL(),
      "Web asset differs from the migration source",
    );
  const run = () =>
    spawnSync("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1"], {
      input: sql,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        PGHOST: url.hostname,
        PGPORT: url.port,
        PGDATABASE: "postgres",
        PGUSER: url.username,
        PGPASSWORD: url.password,
        PGSSLMODE: "verify-full",
        PGSSLROOTCERT: root,
      },
    });
  const installed = run();
  if (installed.error) throw installed.error;
  assert.equal(installed.status, 0, installed.stderr.slice(-560));
  assert.match(installed.stdout, /PalsProxy ready/);
  const db = postgresDatabase({
    url: url.href,
    ca: readFileSync(root, "utf8"),
    schema: "palsproxy",
    connectTimeoutMs: 15000,
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
  });
  t.after(() => db.dispose());
  const steps = [];
  await upgradeDatabase({
    db,
    base: process.cwd(),
    fn: "palsproxy_identity_v1",
    report: async (step) => steps.push(step),
    backup: () => assert.fail("unexpected diff"),
  });
  assert.deepEqual(steps, ["checking"]);
  const { env } = await identityDatabase(t, "postgres");
  env.PG_IDENTITY_RPC = new SupabaseIdentity({
    origin: "https://abcdefghijklmnopqrst.supabase.co",
    key: "sb_secret_synthetic",
    retries: 0,
    fetcher: async (_, options) => {
      const { p_action, p_input, p_request_id } = JSON.parse(options.body);
      return db.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE service_role");
        const row = await tx.first(
          "SELECT public.palsproxy_identity_v1($1,$2::jsonb,$3) AS result",
          [p_action, JSON.stringify(p_input), p_request_id],
        );
        return Response.json(row.result);
      });
    },
  });
  const email = "owner@example.invalid";
  await initialize(
    instanceStore(env),
    { siteName: "Browser", ownerName: "Owner", ownerEmail: email },
    "browser-install-test",
  );
  const auth = await AuthService.create(env);
  const password = crypto.randomUUID();
  const token = await auth.bootstrap(email, password, env.SETUP_SECRET);
  const owner = await auth.session(token);
  assert.equal(owner.role, "owner");
  assert.match(run().stderr, /Existing installation or RPC/);
  assert.equal((await auth.session(token)).id, owner.id);
  await auth.logout(token);
  assert.equal(await auth.session(token), null);
  assert.equal(
    (await auth.session(await auth.login(email, password))).id,
    owner.id,
  );
  const check = await db.transaction((tx) =>
    tx.first(
      "SELECT public.palsproxy_identity_v1('site_upgrade_owner',jsonb_build_object('id',$1::text)) AS allowed",
      [owner.id],
    ),
  );
  assert.equal(check.allowed, true);
});
