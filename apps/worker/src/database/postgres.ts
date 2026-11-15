import { AppError } from "../services/errors.ts";
export type PgRow = Record<string, unknown>;
export interface PgConnection {
  query<T extends PgRow = PgRow>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  close(): Promise<void>;
}
export interface PgTransaction {
  query<T extends PgRow = PgRow>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  first<T extends PgRow = PgRow>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<T | null>;
  requireOne(sql: string, values?: readonly unknown[]): Promise<void>;
}
export type PgOptions = {
  schema: string;
  statementTimeoutMs: number;
  lockTimeoutMs: number;
  serializationRetries?: number;
};
/** Native PG execution, deliberately not a SQLite SQL or D1 metrics adapter. */
export class PostgresDatabase {
  readonly options: PgOptions;
  private connect: () => Promise<PgConnection>;
  private connection?: Promise<PgConnection>;
  private tail: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private poisoned = false;
  constructor(connect: () => Promise<PgConnection>, options: PgOptions) {
    if (!/^palsproxy(?:_[a-z0-9_]{1,53})?$/.test(options.schema))
      throw new AppError(
        "database_configuration_invalid",
        503,
        "PostgreSQL schema配置无效。",
      );
    for (const n of [options.statementTimeoutMs, options.lockTimeoutMs])
      if (!Number.isSafeInteger(n) || n < 1 || n > 120000)
        throw new AppError(
          "database_configuration_invalid",
          503,
          "PostgreSQL超时配置无效。",
        );
    if (
      !Number.isSafeInteger(options.serializationRetries ?? 3) ||
      (options.serializationRetries ?? 3) < 0 ||
      (options.serializationRetries ?? 3) > 5
    )
      throw new AppError(
        "database_configuration_invalid",
        503,
        "PostgreSQL重试配置无效。",
      );
    this.connect = connect;
    this.options = Object.freeze({ ...options });
  }
  transaction<T>(
    work: (tx: PgTransaction) => Promise<T>,
    readOnly = false,
  ): Promise<T> {
    if (this.disposed)
      return Promise.reject(
        new AppError(
          "database_operation_failed",
          503,
          "数据库作用域已关闭。",
          true,
        ),
      );
    const result = this.tail.then(async () => {
      for (let attempt = 0; ; attempt++)
        try {
          return await this.executeTransaction(work, readOnly);
        } catch (error) {
          const code =
            typeof error === "object" && error !== null && "sqlstate" in error
              ? error.sqlstate
              : undefined;
          // Only a server-confirmed abort can replay this SQL-only callback. Network
          // failures and unknown COMMIT results never enter this branch.
          if (
            this.poisoned ||
            !["40001", "40P01"].includes(String(code)) ||
            attempt >= (this.options.serializationRetries ?? 3)
          )
            throw error;
        }
    });
    this.tail = result.catch(() => {});
    return result;
  }
  private async executeTransaction<T>(
    work: (tx: PgTransaction) => Promise<T>,
    readOnly: boolean,
  ): Promise<T> {
    if (this.poisoned)
      throw new AppError(
        "database_operation_failed",
        503,
        "数据库连接结果不明确，请使用原请求标识重试。",
        true,
      );
    const connection = await (this.connection ??= this.connect());
    let begun = false,
      phase = "begin",
      operationIndex = 0;
    try {
      await connection.query(
        readOnly
          ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
          : "BEGIN ISOLATION LEVEL SERIALIZABLE",
      );
      begun = true;
      // Identifiers were allowlisted above; values stay bound parameters.
      await connection.query(
        `SET LOCAL search_path TO "${this.options.schema}", pg_catalog`,
      );
      await connection.query(
        "SELECT set_config('statement_timeout',$1,true),set_config('lock_timeout',$2,true)",
        [
          String(this.options.statementTimeoutMs),
          String(this.options.lockTimeoutMs),
        ],
      );
      const tx: PgTransaction = {
        query: (sql, values) => {
          phase = "query";
          operationIndex++;
          return connection.query(sql, values);
        },
        first: async <T extends PgRow>(
          sql: string,
          values?: readonly unknown[],
        ) => {
          phase = "first";
          operationIndex++;
          return (await connection.query<T>(sql, values)).rows[0] ?? null;
        },
        requireOne: async (sql, values) => {
          phase = "require_one";
          operationIndex++;
          if ((await connection.query(sql, values)).rowCount !== 1)
            throw new AppError(
              "database_transition_conflict",
              409,
              "资源状态已改变，请重新读取。",
              true,
            );
        },
      };
      const result = await work(tx);
      // Never automatically replay a failed/lost COMMIT. Business receipts own recovery.
      phase = "commit";
      await connection.query("COMMIT");
      begun = false;
      return result;
    } catch (error) {
      if (begun)
        try {
          await connection.query("ROLLBACK");
        } catch {
          this.poisoned = true;
        }
      if (error instanceof AppError) throw error;
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : "";
      if (phase === "commit" && !["40001", "40P01"].includes(code))
        this.poisoned = true;
      throw Object.assign(
        new AppError(
          code === "40001" || code === "40P01"
            ? "database_transaction_retry"
            : "database_operation_failed",
          503,
          "数据库操作未完成，请使用原请求标识重试。",
          true,
        ),
        {
          sqlstate: /^[A-Z0-9]{5}$/.test(code) ? code : undefined,
          phase,
          operationIndex,
          serializationReason:
            code === "40001" &&
            error &&
            typeof error === "object" &&
            "message" in error
              ? String(error.message).includes("concurrent update")
                ? "concurrent_update"
                : String(error.message).includes("read/write dependencies")
                  ? "read_write_dependencies"
                  : "other_serialization"
              : undefined,
        },
      );
    }
  }
  async dispose() {
    this.disposed = true;
    await this.tail;
    if (this.connection)
      try {
        await (await this.connection).close();
      } catch {
        /* No business retry during cleanup. */
      }
  }
  read<T>(work: (tx: PgTransaction) => Promise<T>) {
    return this.transaction(work, true);
  }
}
