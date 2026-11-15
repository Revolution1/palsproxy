import test from "node:test";
import assert from "node:assert/strict";
import {
  PostgresDatabase,
  type PgConnection,
} from "../src/database/postgres.ts";
const options = {
  schema: "palsproxy_test_transactions",
  statementTimeoutMs: 8000,
  lockTimeoutMs: 3000,
};
test("PG retries only server-confirmed aborted SQL transactions and retains original inputs", async () => {
  let writes = 0,
    attempts = 0,
    commits = 0,
    rollbacks = 0,
    closes = 0;
  const seen: unknown[] = [];
  const connection: PgConnection = {
    query: async <T extends Record<string, unknown>>(
      sql: string,
      values?: readonly unknown[],
    ) => {
      if (sql === "BEGIN ISOLATION LEVEL SERIALIZABLE") attempts++;
      if (sql === "INSERT_DOMAIN") {
        seen.push(values?.[0]);
        if (++writes === 1)
          throw {
            code: "40001",
            message: "could not serialize access due to concurrent update",
          };
      }
      if (sql === "COMMIT") commits++;
      if (sql === "ROLLBACK") rollbacks++;
      return { rows: [] as T[], rowCount: 1 };
    },
    close: async () => {
      closes++;
    },
  };
  const db = new PostgresDatabase(async () => connection, options);
  await db.transaction((tx) =>
    tx.requireOne("INSERT_DOMAIN", ["original-operation"]),
  );
  await db.dispose();
  assert.deepEqual(seen, ["original-operation", "original-operation"]);
  assert.equal(attempts, 2);
  assert.equal(commits, 1);
  assert.equal(rollbacks, 1);
  assert.equal(closes, 1);
});
test("unknown COMMIT result is never replayed and poisons the current invocation", async () => {
  let attempts = 0,
    commits = 0;
  const db = new PostgresDatabase(
    async () => ({
      query: async <T extends Record<string, unknown>>(sql: string) => {
        if (sql === "BEGIN ISOLATION LEVEL SERIALIZABLE") attempts++;
        if (sql === "COMMIT") {
          commits++;
          throw { code: "ECONNRESET", message: "not exposed" };
        }
        return { rows: [] as T[], rowCount: 1 };
      },
      close: async () => {},
    }),
    options,
  );
  await assert.rejects(
    db.transaction((tx) => tx.requireOne("INSERT_DOMAIN")),
    { code: "database_operation_failed" },
  );
  await assert.rejects(
    db.transaction((tx) => tx.requireOne("INSERT_DOMAIN")),
    { code: "database_operation_failed" },
  );
  assert.equal(attempts, 1);
  assert.equal(commits, 1);
  await db.dispose();
});
test("PG identifiers and retry bounds fail closed; read-only SQL cannot claim mutation retries", async () => {
  for (const schema of [
    "public",
    "palsproxy; DROP SCHEMA public",
    'palsproxy_"escape',
  ])
    assert.throws(
      () =>
        new PostgresDatabase(
          async () => {
            throw Error("must not connect");
          },
          { ...options, schema },
        ),
      { code: "database_configuration_invalid" },
    );
  assert.throws(
    () =>
      new PostgresDatabase(
        async () => {
          throw Error("must not connect");
        },
        { ...options, serializationRetries: 6 },
      ),
  );
  let calls = 0;
  const db = new PostgresDatabase(
    async () => ({
      query: async <T extends Record<string, unknown>>(sql: string) => {
        if (sql === "WRITE_IN_READONLY") {
          calls++;
          throw { code: "25006", message: "private details" };
        }
        return { rows: [] as T[], rowCount: 0 };
      },
      close: async () => {},
    }),
    options,
  );
  await assert.rejects(
    db.read((tx) => tx.query("WRITE_IN_READONLY")),
    (error: unknown) => {
      assert.equal(
        (error as Error).message,
        "数据库操作未完成，请使用原请求标识重试。",
      );
      return true;
    },
  );
  assert.equal(calls, 1);
  await db.dispose();
});

test("PG migration refuses modified SQL and never adopts an unmarked existing schema", async () => {
  const { migratePostgres } =
    await import("../src/database/postgres-migrations.ts");
  let connects = 0;
  const statements: string[] = [];
  const db = new PostgresDatabase(async () => {
    connects++;
    return {
      query: async <T extends Record<string, unknown>>(sql: string) => {
        statements.push(sql);
        return {
          rows: (sql.startsWith("SELECT 1 FROM pg_namespace")
            ? [{ exists: 1 }]
            : []) as unknown as T[],
          rowCount: 0,
        };
      },
      close: async () => {},
    };
  }, options);
  const migration = {
    version: 1,
    name: "0001_identity.sql",
    sql: "SELECT 1",
    sha256: "0".repeat(64),
  };
  await assert.rejects(migratePostgres(db, [migration]), {
    code: "database_configuration_invalid",
  });
  assert.equal(
    connects,
    0,
    "Tampered SQL is rejected before opening a connection",
  );
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(migration.sql),
    ),
  );
  migration.sha256 = Array.from(bytes, (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  await assert.rejects(migratePostgres(db, [migration]), {
    code: "database_configuration_invalid",
  });
  assert.ok(statements.includes("ROLLBACK"));
  assert.equal(
    statements.some((s) => /^(CREATE|DROP|REVOKE)/.test(s)),
    false,
    "Unowned schema is never modified",
  );
  await db.dispose();
});
