import { Client, type QueryResult } from "pg";
import { spawn } from "node:child_process";
import { Duplex, Readable, Writable } from "node:stream";
import { PostgresDatabase } from "../../src/database/postgres.ts";
import type { PostgresConnectionOptions } from "../../src/adapters/postgres-driver.ts";
import { AppError } from "../../src/services/errors.ts";
/** Explicit local test route only. nc tunnels encrypted PG through the user's loopback HTTP proxy.
 * Production adapters and Workers never import or depend on nc/local infrastructure. */
export function proxiedTestPostgres(
  options: PostgresConnectionOptions,
  proxy: string,
) {
  if (!/^127\.0\.0\.1:\d{1,5}$/.test(proxy))
    throw Error("Test proxy must be explicit loopback address");
  const url = new URL(options.url),
    host = url.hostname,
    port = url.port || "5432";
  for (const key of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"])
    url.searchParams.delete(key);
  return new PostgresDatabase(async () => {
    const child = spawn(
      "/usr/bin/nc",
      ["-w", "60", "-X", "connect", "-x", proxy, host, port],
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    const stream = Duplex.fromWeb({
      readable: Readable.toWeb(child.stdout),
      writable: Writable.toWeb(child.stdin),
    }) as Duplex & {
      connect: () => Duplex;
      setNoDelay: () => Duplex;
      setKeepAlive: () => Duplex;
    };
    stream.connect = () => {
      queueMicrotask(() => stream.emit("connect"));
      return stream;
    };
    stream.setNoDelay = () => stream;
    stream.setKeepAlive = () => stream;
    child.on("error", () =>
      stream.destroy(Error("Test proxy transport failed")),
    );
    const client = new Client({
      connectionString: url.href,
      stream: () => stream,
      ssl: { ca: options.ca, rejectUnauthorized: true, servername: host },
      connectionTimeoutMillis: options.connectTimeoutMs,
      query_timeout: options.statementTimeoutMs + options.lockTimeoutMs + 2000,
      application_name: "palsproxy-test",
    });
    client.on("error", () => {});
    const close = async () => {
      // A failed CONNECT/TLS handshake may never acknowledge pg's graceful end.
      // Bound local teardown and always release the tunnel child and pipe.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          client.end().catch(() => {}),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
        stream.destroy();
        child.kill("SIGTERM");
      }
    };
    try {
      await client.connect();
    } catch {
      await close();
      throw new AppError(
        "database_connection_failed",
        503,
        "测试数据库连接失败。",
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
          ),
          last = (Array.isArray(result) ? result.at(-1) : result) as
            QueryResult<T> | undefined;
        return { rows: last?.rows ?? [], rowCount: last?.rowCount ?? null };
      },
      close,
    };
  }, options);
}
