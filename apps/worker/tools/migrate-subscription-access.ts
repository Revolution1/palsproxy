import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { postgresDatabase } from "../src/adapters/postgres-driver.ts";
import {
  migrateAccess,
  postgresQueries,
  type Query,
} from "./subscription-access-migration.ts";

// Explicit offline operator command. Do not surface transport errors, database
// responses, selected rows, secrets, or configuration paths in the console.
function d1Queries(env: Record<string, string | undefined>): Query {
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    D1_DATABASE_ID: database,
    CLOUDFLARE_API_TOKEN: token,
  } = env;
  if (
    !account ||
    !/^[0-9a-f]{32}$/i.test(account) ||
    !database ||
    !/^[0-9a-f-]{36}$/i.test(database) ||
    !token
  )
    throw Error("configuration");
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  return async (sql, payload) => {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sql,
        params: payload === undefined ? [] : [payload],
      }),
    });
    if (!response.ok) throw Error("d1_request");
    const body = (await response.json()) as {
      success: boolean;
      result?: { success: boolean; results: Record<string, unknown>[] }[];
    };
    const result = body.result?.[0];
    if (
      !body.success ||
      body.result?.length !== 1 ||
      !result?.success ||
      !Array.isArray(result.results)
    )
      throw Error("d1_response");
    return result.results;
  };
}
async function run() {
  const { values } = parseArgs({
    options: {
      "env-file": { type: "string" },
      provider: { type: "string" },
      schema: { type: "string" },
      apply: { type: "boolean" },
      verify: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "migrate-subscription-access.ts --provider d1|postgres --env-file <private.env> [--schema palsproxy] [--apply | --verify]\nDefault: read-only plan. Apply during maintenance after schema migration. Verify after Agent restart.",
    );
    return;
  }
  const provider = values.provider;
  if (
    !values["env-file"] ||
    (values.apply && values.verify) ||
    (provider !== "postgres" && provider !== "d1") ||
    (provider === "d1" && values.schema)
  )
    throw Error("configuration");
  const path = resolve(values["env-file"]);
  const env = parseEnv(await readFile(path, "utf8"));
  const mode = values.apply ? "apply" : values.verify ? "verify" : "plan";
  const execute = (query: Query) =>
    migrateAccess(query, provider, env.DATA_ENCRYPTION_KEY, mode);
  if (provider === "d1") return execute(d1Queries(env));
  if (!env.DATABASE_URL) throw Error("configuration");
  const db = postgresDatabase({
    url: env.DATABASE_URL,
    schema: values.schema ?? "palsproxy",
    ca: await readFile(
      resolve(dirname(path), env.DATABASE_CA_CERT_PATH ?? "supabase-ca.crt"),
      "utf8",
    ),
    connectTimeoutMs: 15000,
    statementTimeoutMs: 8000,
    lockTimeoutMs: 3000,
  });
  try {
    return await db.transaction(
      (tx) => execute(postgresQueries(tx)),
      mode !== "apply",
    );
  } finally {
    await db.dispose();
  }
}
try {
  const report = await run();
  if (report) {
    console.log(JSON.stringify(report));
    if (!report.ok) process.exitCode = 2;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "";
  const code = (error as { code?: string })?.code;
  const reason =
    code === "encryption_not_configured" ||
    code === "encrypted_data_unavailable"
      ? code
      : [
            "configuration",
            "d1_request",
            "d1_response",
            "access_schema_missing",
            "node_mismatch",
          ].includes(message)
        ? message
        : "access_migration_failed";
  console.error(JSON.stringify({ error: reason }));
  process.exitCode = 1;
}
