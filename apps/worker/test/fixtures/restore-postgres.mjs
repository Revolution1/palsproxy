import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";

// Restore only the disposable database created by test-postgres-release.sh.
export function restoreTestBackup({ url, path, dir, restored }) {
  const { schema } = restored;
  assert.match(schema, /^palsproxy(?:_[a-z0-9_]+)?$/);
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
  return version;
}
