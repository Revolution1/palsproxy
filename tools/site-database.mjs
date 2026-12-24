import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { postgresDatabase } from "../apps/worker/src/adapters/postgres-driver.ts";
import { migratePostgres } from "../apps/worker/src/database/postgres-migrations.ts";
import { backupSite } from "./site-backup.mjs";

function failure(upgradeReason, message) {
  return Object.assign(new Error(message), { upgradeReason });
}

export function databaseTarget(origin, url) {
  const project = new URL(origin).hostname.split(".")[0],
    db = new URL(url);
  if (
    origin !== "https://" + project + ".supabase.co" ||
    !/^[a-z0-9]{20}$/.test(project) ||
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    db.search ||
    db.hash ||
    db.pathname !== "/postgres" ||
    !db.password ||
    !db.username ||
    (db.port && db.port !== "5432") ||
    !(
      db.hostname === "db." + project + ".supabase.co" ||
      (/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(db.hostname) &&
        db.username.endsWith("." + project))
    )
  )
    throw failure(
      "database_target",
      "Expected the same Supabase project and TLS direct or session connection",
    );
}

function readMigrations(base) {
  const dir = join(base, "packages/database/postgres/migrations");
  return readdirSync(dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((name, i) => {
      const sql = readFileSync(join(dir, name), "utf8");
      if (Number(name.slice(0, 4)) !== i + 1) throw Error("Missing migration");
      return {
        version: i + 1,
        name,
        sql,
        sha256: createHash("sha256").update(sql).digest("hex"),
      };
    });
}

export async function inspectRPC(tx, signature) {
  return tx.first(
    `SELECT pg_get_functiondef(oid) AS definition,proacl::text AS acl,pg_get_userbyid(proowner) AS owner,
 obj_description(oid,'pg_proc') AS marker,prosrc AS body,
 NOT EXISTS (SELECT 1 FROM aclexplode(proacl) a
   WHERE a.grantee<>proowner AND (a.grantee<>'service_role'::regrole OR a.is_grantable)) AS exclusive,
 NOT prosecdef AND has_function_privilege('service_role',oid,'EXECUTE')
 AND NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE') AS restricted
 FROM pg_proc WHERE oid=to_regprocedure($1)`,
    [signature],
  );
}

export async function upgradeDatabase({
  db,
  base,
  fn,
  backup,
  report,
  automatic = false,
}) {
  if (!/^palsproxy_identity(?:_test_[a-f0-9]{16})?_v1$/.test(fn))
    throw Error("Invalid RPC");
  const { schema } = db.options;
  const migrations = readMigrations(base);
  // Only load the checked, pinned, official panel after build integrity checks.
  const { identityBody, installSupabaseIdentity } = await import(
    pathToFileURL(
      join(base, "apps/worker/src/database/supabase-identity-install.ts"),
    )
  );
  const body = identityBody(schema);
  const signature = "public." + fn + "(text,jsonb,text)";
  async function inspect() {
    return db.transaction(async (tx) => {
      const { rows } = await tx.query(
        "SELECT version,name,sha256 FROM palsproxy_migrations ORDER BY version",
      );
      if (
        !rows.length ||
        rows.some(
          ({ version, name, sha256 }, i) =>
            version !== i + 1 ||
            name !== migrations[i]?.name ||
            sha256 !== migrations[i].sha256,
        )
      )
        throw failure("migration_history", "Migration history differs");
      const rpc = await inspectRPC(tx, signature);
      if (!rpc || rpc.marker !== "palsproxy identity v1 " + schema || !rpc.acl)
        throw failure("rpc_ownership", "Unverified RPC ownership");
      return {
        pending: rows.length !== migrations.length,
        rpc,
        change: rpc.body !== body || !rpc.restricted,
      };
    }, true);
  }
  const initial = await inspect();
  if (initial.pending || initial.change) {
    if (automatic)
      throw failure(
        "manual_database",
        "Database changes require a manual upgrade",
      );
    await report("backup");
    const sha = await backup(initial.rpc);
    await report("migrating", sha);
    const check = await inspect();
    if (
      check.pending !== initial.pending ||
      JSON.stringify(check.rpc) !== JSON.stringify(initial.rpc)
    )
      throw Error("Database changed during backup");
    if (initial.pending) await migratePostgres(db, migrations);
    await report("rpc");
    if (initial.change) await installSupabaseIdentity(db, fn);
  }
  await report("checking");
  const final = await inspect();
  if (final.pending || final.change) throw Error("Database not ready");
  await db.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE service_role");
    const row = await tx.first(
      `SELECT public."${fn}"('routing_rules_read','{}'::jsonb) AS value`,
    );
    if (!Number.isSafeInteger(row?.value?.revision))
      throw Error("Service role check failed");
  }, true);
}

export async function prepareDatabase({
  base,
  origin,
  secrets,
  receipt,
  report,
  store,
}) {
  const {
    SITE_DATABASE_URL: url,
    SITE_DATABASE_CA: ca,
    SITE_DATABASE_SCHEMA: schema = "palsproxy",
    SITE_BACKUP_KEY: secret,
    SITE_BACKUP_BUCKET: bucket,
  } = secrets;
  if (!URL.canParse(url) || !URL.canParse(origin))
    throw failure("database_target", "Missing or invalid database target");
  databaseTarget(origin, url);
  if (!ca) throw failure("database_ca", "Missing TLS root");
  const db = postgresDatabase({
    url,
    ca,
    schema,
    connectTimeoutMs: 15000,
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
  });
  try {
    await upgradeDatabase({
      db,
      base,
      fn: "palsproxy_identity_v1",
      automatic: receipt.automatic,
      report,
      backup: (rpc) =>
        backupSite(
          {
            url,
            ca,
            schema,
            secret,
            bucket,
            rpc,
            plan: receipt.plan,
            id: receipt.id,
          },
          store,
        ),
    });
  } finally {
    await db.dispose();
  }
}
