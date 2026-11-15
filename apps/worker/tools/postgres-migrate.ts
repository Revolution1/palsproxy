import { parseArgs, parseEnv } from "node:util";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { postgresDatabase } from "../src/adapters/postgres-driver.ts";
import { migratePostgres } from "../src/database/postgres-migrations.ts";
import { installSupabaseIdentity } from "../src/database/supabase-identity-install.ts";
/** Explicit deployment tool. No invocation from application startup or HTTP handlers. */
let db: ReturnType<typeof postgresDatabase> | undefined;
try {
  const { values } = parseArgs({
    options: {
      "env-file": { type: "string" },
      schema: { type: "string", default: "palsproxy" },
      apply: { type: "boolean", default: false },
      "supabase-identity-function": { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "postgres-migrate.ts [--schema palsproxy] [--env-file <private.env> --apply] [--supabase-identity-function palsproxy_identity_v1]\nWithout --apply, prints the migration plan without connecting.",
    );
  } else {
    const directory = new URL(
      "../../../packages/database/postgres/migrations/",
      import.meta.url,
    );
    const migrations = await Promise.all(
      (await readdir(directory))
        .filter((n) => /^\d{4}_[a-z0-9_]+\.sql$/.test(n))
        .sort()
        .map(async (name) => {
          const sql = await readFile(new URL(name, directory), "utf8");
          return {
            version: Number(name.slice(0, 4)),
            name,
            sql,
            sha256: createHash("sha256").update(sql).digest("hex"),
          };
        }),
    );
    if (!/^palsproxy(?:_[a-z0-9_]{1,53})?$/.test(values.schema!)) throw Error();
    if (!values.apply)
      console.log(
        JSON.stringify({
          mode: "plan",
          schema: values.schema,
          migrations: migrations.map(({ version, name, sha256 }) => ({
            version,
            name,
            sha256,
          })),
          rpc: values["supabase-identity-function"] ?? null,
        }),
      );
    else {
      if (!values["env-file"]) throw Error();
      const path = resolve(values["env-file"]),
        secret = parseEnv(await readFile(path, "utf8"));
      if (!secret.DATABASE_URL) throw Error();
      const ca = secret.DATABASE_CA_CERT_PATH
        ? await readFile(
            resolve(dirname(path), secret.DATABASE_CA_CERT_PATH),
            "utf8",
          )
        : await readFile(resolve(dirname(path), "supabase-ca.crt"), "utf8");
      db = postgresDatabase({
        url: secret.DATABASE_URL,
        ca,
        schema: values.schema!,
        connectTimeoutMs: 15000,
        statementTimeoutMs: 8000,
        lockTimeoutMs: 3000,
      });
      const result = await migratePostgres(db, migrations);
      if (values["supabase-identity-function"])
        await installSupabaseIdentity(db, values["supabase-identity-function"]);
      console.log(
        JSON.stringify({
          mode: "applied",
          ...result,
          rpc_installed: !!values["supabase-identity-function"],
        }),
      );
    }
  }
} catch (error) {
  console.error(
    JSON.stringify({
      error: "postgres_preparation_failed",
      code:
        (error as { code?: string }).code === "database_configuration_invalid"
          ? "database_configuration_invalid"
          : undefined,
    }),
  );
  process.exitCode = 1;
} finally {
  await db?.dispose();
}
