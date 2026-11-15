import { Client, type ClientConfig } from "pg";
import { AppError } from "../services/errors.ts";
import { PostgresDatabase, type PgOptions } from "../database/postgres.ts";
export type PostgresConnectionOptions = PgOptions & {
  url: string;
  ca?: string;
  connectTimeoutMs: number;
};
function managedDatabase(
  config: ClientConfig,
  options: PgOptions & { connectTimeoutMs: number },
) {
  if (
    !Number.isSafeInteger(options.connectTimeoutMs) ||
    options.connectTimeoutMs < 1 ||
    options.connectTimeoutMs > 60000
  )
    throw new AppError(
      "database_configuration_invalid",
      503,
      "PostgreSQL连接超时配置无效。",
    );
  return new PostgresDatabase(async () => {
    const client = new Client({
      ...config,
      connectionTimeoutMillis: options.connectTimeoutMs,
      query_timeout: options.statementTimeoutMs + options.lockTimeoutMs + 2000,
      application_name: "palsproxy",
    });
    client.on("error", () => {
      /* The next query fails through the redacted adapter. */
    });
    try {
      await client.connect();
    } catch {
      await client.end().catch(() => {});
      throw new AppError(
        "database_connection_failed",
        503,
        "数据库连接暂时不可用。",
        true,
      );
    }
    return {
      query: async <T extends Record<string, unknown>>(
        sql: string,
        values?: readonly unknown[],
      ) => {
        const result = await client.query<T>(
          sql,
          values ? [...values] : undefined,
        );
        const last = Array.isArray(result) ? result.at(-1) : result;
        return { rows: last?.rows ?? [], rowCount: last?.rowCount ?? null };
      },
      close: () => client.end(),
    };
  }, options);
}
/** Native Node direct connections support private CAs; Workers direct sockets do not. */
export function postgresDatabase(options: PostgresConnectionOptions) {
  let connectionString: string;
  try {
    const url = new URL(options.url);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.username ||
      !url.password ||
      !url.hostname ||
      !url.pathname.slice(1)
    )
      throw Error();
    if (
      typeof navigator !== "undefined" &&
      navigator.userAgent === "Cloudflare-Workers" &&
      options.ca
    )
      throw Error();
    for (const key of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"])
      url.searchParams.delete(key);
    connectionString = url.href;
  } catch {
    throw new AppError(
      "database_configuration_invalid",
      503,
      "PostgreSQL直连配置无效；Workers自定义CA连接须使用Hyperdrive。",
    );
  }
  return managedDatabase(
    {
      connectionString,
      ssl: {
        rejectUnauthorized: true,
        ...(options.ca ? { ca: options.ca } : {}),
      },
    },
    options,
  );
}
