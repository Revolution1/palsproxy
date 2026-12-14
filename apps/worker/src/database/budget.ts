import type { Bindings } from "../types.ts";
import type { Database, DatabaseResult, DatabaseStatement } from "./port.ts";
import { databaseConfig, type BudgetPool } from "./config.ts";
import { AppError } from "../services/errors.ts";
const origins = new WeakMap<Database, Database>();
const denied = () =>
  new AppError(
    "database_write_budget_exceeded",
    429,
    "本实例的数据库写入预算不足，请稍后重试。",
    true,
  );
const unavailable = () =>
  new AppError(
    "database_budget_unavailable",
    503,
    "数据库预算保护暂时不可用。",
    true,
  );
async function call(env: Bindings, body: unknown) {
  if (!env.DATABASE_BUDGET) throw unavailable();
  try {
    return await env.DATABASE_BUDGET.get(
      env.DATABASE_BUDGET.idFromName("database-budget"),
    ).fetch("https://database-budget.internal/budget", {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch {
    throw unavailable();
  }
}
export async function readDatabaseBudget(env: Bindings) {
  const config = databaseConfig(env);
  if (config.mode === "off")
    return {
      mode: "off",
      provider: config.provider,
      basis: "project_local_accounting",
      day: new Date().toISOString().slice(0, 10),
      reset_at: new Date(
        (Math.floor(Date.now() / 86400000) + 1) * 86400000,
      ).toISOString(),
      daily_write_rows: config.limits.daily_write_rows,
      headroom_percent: config.limits.headroom_percent,
      pools: [],
    };
  const result = await call(env, { action: "status" });
  if (!result.ok) throw unavailable();
  return result.json();
}
/** One reservation per HTTP request/task, not per query. No transparent retries. */
export async function withDatabaseBudget<T>(
  env: Bindings,
  pool: BudgetPool,
  task: (scoped: Bindings) => Promise<T>,
  agentReport = false,
): Promise<T> {
  const config = databaseConfig(env);
  if (config.mode === "off" || !env.DB) return task(env);
  const base = origins.get(env.DB) ?? env.DB;
  const id = crypto.randomUUID();
  let amount = 0,
    actual = 0,
    expires = 0,
    uncertain = false,
    closed = false;
  let pending: Promise<void> | undefined;
  async function admit() {
    if (closed || uncertain || (amount && Date.now() >= expires))
      throw denied();
    if (!pending)
      pending = (async () => {
        const response = await call(env, { action: "reserve", id, pool, agentReport });
        if (response.status === 429) throw denied();
        if (!response.ok) throw unavailable();
        const receipt = (await response.json()) as {
          amount: number;
          expires: number;
        };
        amount = receipt.amount;
        expires = receipt.expires;
      })();
    await pending;
    if (closed || Date.now() >= expires || actual >= amount) throw denied();
  }
  let tail: Promise<unknown> = Promise.resolve();
  function execute<R>(readOnly: boolean, run: () => Promise<DatabaseResult<R>[]>) {
    const result = tail.then(() => {
      // SQLite single SELECT only. Preserve ordering and all guards after a write.
      if (readOnly && !pending && !closed) return run();
      return executeOne(run);
    });
    tail = result.catch(() => {});
    return result;
  }
  async function executeOne<R>(run: () => Promise<DatabaseResult<R>[]>) {
    await admit();
    let results: DatabaseResult<R>[];
    try {
      results = await run();
    } catch (error) {
      uncertain = true;
      throw error;
    }
    for (const result of results) {
      const writes = result.meta.rows_written;
      if (!Number.isSafeInteger(writes) || writes < 0) {
        uncertain = true;
        throw unavailable();
      }
      actual += writes;
    }
    // A statement's cost is only known after execution. Never mask its committed
    // result with a quota error; stop following queries and trip the pool instead.
    return results;
  }
  const underlying = new WeakMap<DatabaseStatement, DatabaseStatement>();
  const reads = new WeakSet<DatabaseStatement>();
  function wrap(statement: DatabaseStatement, readOnly: boolean): DatabaseStatement {
    const result: DatabaseStatement = {
      bind: (...values) => wrap(statement.bind(...values), readOnly),
      all: async <T>() =>
        (await execute(readOnly, () => statement.all<T>().then((r) => [r])))[0],
      run: async <T>() =>
        (await execute(readOnly, () => statement.run<T>().then((r) => [r])))[0],
      first: async <T>(column?: string) => {
        const result = (
          await execute(readOnly, () =>
            statement.all<Record<string, unknown>>().then((r) => [r]),
          )
        )[0].results[0];
        if (!result) return null;
        if (column !== undefined) {
          if (!(column in result)) throw Error("Column not found");
          return result[column] as T;
        }
        return result as T;
      },
    };
    if (readOnly) reads.add(result);
    underlying.set(result, statement);
    return result;
  }
  const database: Database = {
    prepare: (sql) => wrap(base.prepare(sql), /^\s*SELECT\s/i.test(sql) && !sql.includes(";")),
    batch: async <T>(statements: DatabaseStatement[]) =>
      execute(statements.every(s => reads.has(s)), () =>
        base.batch<T>(
          statements.map((s) => {
            const original = underlying.get(s);
            if (!original) throw Error("Mixed database scopes");
            return original;
          }),
        ),
      ),
  };
  origins.set(database, base);
  try {
    return await task({ ...env, DB: database });
  } finally {
    closed = true;
    await tail;
    if (amount) {
      // A failed settlement leaves the full reservation held, then burned at expiry.
      try {
        await call(env, { action: "settle", id, actual, uncertain });
      } catch {
        /* Conservative hold, not an automatic retry of business work. */
      }
    }
  }
}
