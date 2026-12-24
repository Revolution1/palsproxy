import type { PostgresDatabase } from "./postgres.ts";
import { AppError } from "../services/errors.ts";
export const migrationLedger =
  "CREATE TABLE IF NOT EXISTS palsproxy_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,sha256 TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp())";
export type PostgresMigration = {
  version: number;
  name: string;
  sql: string;
  sha256: string;
};
/** Caller owns this selected schema. Never adopts an unmarked existing schema. */
export async function migratePostgres(
  db: PostgresDatabase,
  migrations: readonly PostgresMigration[],
) {
  const schema = db.options.schema;
  if (
    !migrations.length ||
    migrations.some(
      (m, i) =>
        m.version !== i + 1 || !m.sql || !/^[a-f0-9]{64}$/.test(m.sha256),
    )
  )
    throw new AppError("database_configuration_invalid", 503, "迁移清单无效。");
  for (const migration of migrations) {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(migration.sql),
    );
    const actual = Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (actual !== migration.sha256)
      throw new AppError(
        "database_configuration_invalid",
        503,
        "迁移内容校验和无效。",
      );
  }
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "palsproxy:migrations:" + schema,
    ]);
    const existing = await tx.first(
      "SELECT 1 FROM pg_namespace WHERE nspname=$1",
      [schema],
    );
    if (
      existing &&
      !(await tx.first(
        "SELECT 1 FROM pg_tables WHERE schemaname=$1 AND tablename='palsproxy_migrations'",
        [schema],
      ))
    )
      throw new AppError(
        "database_configuration_invalid",
        503,
        "目标schema不是已确认的PalsProxy数据库。",
      );
    await tx.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    // Use PostgreSQL's mature heap engine for application tables. Supabase
    // projects may default to experimental OrioleDB; never alter that global default.
    await tx.query("SET LOCAL default_table_access_method='heap'");
    await tx.query(`REVOKE ALL ON SCHEMA "${schema}" FROM PUBLIC`);
    await tx.query(migrationLedger);
    const applied = await tx.query<{
      version: number;
      name: string;
      sha256: string;
    }>("SELECT version,name,sha256 FROM palsproxy_migrations ORDER BY version");
    if (
      applied.rows.some(
        (row, i) =>
          !migrations[i] ||
          row.version !== migrations[i].version ||
          row.name !== migrations[i].name ||
          row.sha256 !== migrations[i].sha256,
      )
    )
      throw new AppError(
        "database_configuration_invalid",
        503,
        "迁移版本或校验和不匹配。",
      );
    let count = 0;
    for (const migration of migrations.slice(applied.rows.length)) {
      await tx.query(migration.sql);
      await tx.query(
        "INSERT INTO palsproxy_migrations(version,name,sha256) VALUES($1,$2,$3)",
        [migration.version, migration.name, migration.sha256],
      );
      count++;
    }
    await tx.query(
      `REVOKE ALL ON ALL TABLES IN SCHEMA "${schema}" FROM PUBLIC`,
    );
    return { applied: count, version: migrations.length };
  });
}
