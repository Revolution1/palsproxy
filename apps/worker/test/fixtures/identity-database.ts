import { createTestWorker } from "./miniflare.ts";
import type { TestContext } from "node:test";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import type { Bindings } from "../../src/types.ts";
import { proxiedTestPostgres } from "./postgres-proxy.ts";
import { SupabaseIdentity } from "../../src/adapters/supabase-identity.ts";
import { installSupabaseIdentity } from "../../src/database/supabase-identity-install.ts";
import { z } from "@palsproxy/contracts";
import { createRequire } from "node:module";
import { migrationStatements } from "./migration-statements.ts";
import { postgresDatabase } from "../../src/adapters/postgres-driver.ts";
import { migratePostgres } from "../../src/database/postgres-migrations.ts";
export async function identityDatabase(
  t: TestContext,
  provider: "d1" | "postgres" | "supabase_rpc",
  lifecycleOptions: {
    preserve?: () => boolean;
    fromRelease?: "0.1.1";
  } = {},
) {
  const env: Bindings = {
    DATABASE_PROVIDER: provider === "supabase_rpc" ? "postgres" : provider,
    DATABASE_WRITE_BUDGET_MODE: "off",
    AUTH_EMAIL_PASSWORD_ENABLED: "true",
    AUTH_GITHUB_ENABLED: "true",
    AUTH_CONFIG_REVISION: "1",
    SETUP_SECRET: "isolated-identity-test-setup-secret-32-characters",
    APP_ORIGIN: "https://palsproxy.example.test",
  };
  if (provider === "d1") {
    const mf = createTestWorker({
      modules: true,
      script: 'export default {fetch(){return new Response("fixture")}}',
      compatibilityDate: "2026-08-06",
      d1Databases: { DB: "identity-test" },
    });
    t.after(() => mf.dispose());
    const db = await mf.getD1Database("DB");
    env.DB = db as unknown as Bindings["DB"];
    const directory = new URL(
      "../../../../packages/database/migrations/",
      import.meta.url,
    );
    const install = async (name: string) => {
      const sql = migrationStatements(
        await readFile(new URL(name, directory), "utf8"),
      );
      if (sql.length) await db.batch(sql.map((s) => db.prepare(s)));
    };
    const all = (await readdir(directory)).filter((n) => n.endsWith(".sql")).sort();
    const deferred = lifecycleOptions.fromRelease
      ? all.filter((n) => Number(n.slice(0, 4)) > 145)
      : [];
    for (const name of all) if (!deferred.includes(name)) await install(name);
    return {
      env,
      upgrade: async () => {
        for (const name of deferred) await install(name);
      },
      scoped: async <T>(work: (env: Bindings) => Promise<T>) => work(env),
      count: async (table: "members" | "sessions" | "password_credentials") =>
        Number(await db.prepare(`SELECT COUNT(*) n FROM ${table}`).first("n")),
      invite: async (id: string, hash: string, owner: string, now: number) => {
        await db
          .prepare(
            "INSERT INTO invitations(id,token_hash,created_by,created_at,expires_at) VALUES(?,?,?,?,?)",
          )
          .bind(id, hash, owner, now, now + 3600)
          .run();
      },
      setStatus: async (id: string, status: "active" | "suspended") => {
        await db
          .prepare("UPDATE members SET status=? WHERE id=?")
          .bind(status, id)
          .run();
      },
    };
  }
  const path = process.env.PALSPROXY_TEST_POSTGRES_ENV;
  if (!path)
    throw Error(
      "Set PALSPROXY_TEST_POSTGRES_ENV to a private env file; never put the URL on the command line.",
    );
  const secrets = parseEnv(await readFile(path, "utf8"));
  const url = secrets.DATABASE_URL;
  if (!url) throw Error("DATABASE_URL is missing in the private env file.");
  const ca = await readFile(
    secrets.DATABASE_CA_CERT_PATH ?? join(dirname(path), "supabase-ca.crt"),
    "utf8",
  );
  const schema = "palsproxy_test_" + crypto.randomUUID().replaceAll("-", "");
  const options = {
    url,
    ca,
    schema,
    connectTimeoutMs: 15000,
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
  };
  const connect = () =>
    process.env.PALSPROXY_TEST_PG_PROXY
      ? proxiedTestPostgres(options, process.env.PALSPROXY_TEST_PG_PROXY)
      : postgresDatabase(options);
  const db = connect();
  env.PG = db;
  const directory = new URL(
    "../../../../packages/database/postgres/migrations/",
    import.meta.url,
  );
  const migrations = await Promise.all(
    (await readdir(directory))
      .filter((n) => n.endsWith(".sql"))
      .sort()
      .map(async (name, i) => {
        const sql = await readFile(new URL(name, directory), "utf8");
        return {
          version: i + 1,
          name,
          sql,
          sha256: createHash("sha256").update(sql).digest("hex"),
        };
      }),
  );
  let rpcManifestPath: string | undefined;
  let created = false;
  let rpcFunction: string | undefined;
  t.after(async () => {
    if (lifecycleOptions.preserve?.()) {
      if (rpcManifestPath)
        await writeFile(
          rpcManifestPath,
          JSON.stringify({
            schema,
            function: rpcFunction,
            phase: "external_cleanup_pending",
          }) + "\n",
          { mode: 0o600 },
        );
      await db.dispose();
      return;
    }
    let cleaned = false;
    try {
      if (created)
        await db.transaction(async (tx) => {
          const marker = await tx.first<{ sha256: string }>(
            "SELECT sha256 FROM palsproxy_migrations WHERE version=1",
          );
          if (marker?.sha256 !== migrations[0].sha256)
            throw Error("Test ownership marker changed; cleanup refused.");
          if (rpcFunction) {
            const row = await tx.first<{ marker: string | null }>(
              "SELECT obj_description(oid,'pg_proc') AS marker FROM pg_proc WHERE oid=to_regprocedure($1)",
              ["public." + rpcFunction + "(text,jsonb,text)"],
            );
            if (row) {
              if (row.marker !== "palsproxy identity v1 " + schema)
                throw Error("RPC cleanup ownership mismatch");
              await tx.query(
                `DROP FUNCTION public."${rpcFunction}"(text,jsonb,text)`,
              );
            }
            await tx.query("NOTIFY pgrst, 'reload schema'");
          }
          await tx.query(`DROP SCHEMA "${schema}" CASCADE`);
        });
      cleaned = true;
    } finally {
      if (rpcManifestPath)
        await writeFile(
          rpcManifestPath,
          JSON.stringify({
            schema,
            function: rpcFunction,
            phase: cleaned ? "cleanup_finished" : "cleanup_pending",
          }) + "\n",
          { mode: 0o600 },
        );
      await db.dispose();
    }
  });
  await migratePostgres(
    db,
    lifecycleOptions.fromRelease ? migrations.slice(0, 103) : migrations,
  );
  created = true;
  if (provider === "supabase_rpc") {
    const project = decodeURIComponent(new URL(url).username).split(".")[1];
    rpcFunction =
      "palsproxy_identity_test_" +
      crypto.randomUUID().replaceAll("-", "").slice(0, 16) +
      "_v1";
    const folder = "work/identity-rpc-test/" + schema;
    await mkdir(folder, { recursive: true, mode: 0o700 });
    rpcManifestPath = folder + "/rpc-resources.json";
    await writeFile(
      rpcManifestPath,
      JSON.stringify({
        schema,
        function: rpcFunction,
        phase: "install_started",
      }) + "\n",
      { mode: 0o600 },
    );
    await installSupabaseIdentity(db, rpcFunction);
    env.SUPABASE_IDENTITY_FUNCTION = rpcFunction;
    env.SUPABASE_URL = "https://" + project + ".supabase.co";
    env.SUPABASE_SECRET_KEY = secrets.SUPABASE_SECRET_KEY;
    const require = createRequire(import.meta.url),
      undici = require(
        require.resolve("undici", {
          paths: [dirname(require.resolve("miniflare"))],
        }),
      ),
      proxy = new undici.ProxyAgent("http://127.0.0.1:10808");
    t.after(() => proxy.close());
    env.POSTGRES_FEATURE_SET = "identity-preview";
    env.PG_IDENTITY_RPC = new SupabaseIdentity({
      origin: "https://" + project + ".supabase.co",
      key: secrets.SUPABASE_SECRET_KEY ?? "",
      functionName: rpcFunction,
      fetcher: (input, init) =>
        undici.fetch(input, { ...init, dispatcher: proxy }),
    });
    // Read-only readiness probe, never replay an uncertain business write.
    let ready = false;
    for (let i = 0; i < 15; i++)
      try {
        await env.PG_IDENTITY_RPC.call("instance_read", {}, z.unknown());
        ready = true;
        break;
      } catch (error) {
        if (i === 14 || (error as { rpcCode?: string }).rpcCode !== "PGRST202")
          throw error;
        await new Promise((r) => setTimeout(r, 500));
      }
    if (!ready) throw Error("RPC not ready");
  }
  return {
    env,
    upgrade: () => migratePostgres(db, migrations),
    scoped: async <T>(work: (env: Bindings) => Promise<T>) => {
      const connection = connect();
      try {
        return await work({ ...env, PG: connection });
      } finally {
        await connection.dispose();
      }
    },
    count: (table: "members" | "sessions" | "password_credentials") =>
      db.read(async (tx) =>
        Number(
          (await tx.first<{ n: string }>(`SELECT COUNT(*) n FROM ${table}`))!.n,
        ),
      ),
    invite: async (id: string, hash: string, owner: string, now: number) => {
      await db.transaction((tx) =>
        tx.query(
          "INSERT INTO invitations(id,token_hash,created_by,created_at,expires_at) VALUES($1,$2,$3,$4,$5)",
          [id, hash, owner, now, now + 3600],
        ),
      );
    },
    setStatus: async (id: string, status: "active" | "suspended") => {
      await db.transaction((tx) =>
        tx.query("UPDATE members SET status=$1 WHERE id=$2", [status, id]),
      );
    },
  };
}
