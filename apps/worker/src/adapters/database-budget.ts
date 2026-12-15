import type { DurableObjectState } from "@cloudflare/workers-types";
import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { databaseConfig, poolLimits } from "../database/config.ts";
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }).strict(),
  z
    .object({
      action: z.literal("reserve"),
      id: z.uuid(),
      agentReport: z.boolean().optional(),
      pool: z.enum(["ordinary", "recovery", "retention", "reads"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("settle"),
      id: z.uuid(),
      actual: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      uncertain: z.boolean(),
    })
    .strict(),
]);
/** Private binding only. No public route, credentials, SQL, or caller supplied clock. */
export class DatabaseBudget {
  private state: DurableObjectState;
  private env: Bindings;
  constructor(state: DurableObjectState, env: Bindings) {
    this.state = state;
    this.env = env;
    state.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS budget_pools(pool TEXT PRIMARY KEY,day TEXT NOT NULL,spent INTEGER NOT NULL,held INTEGER NOT NULL,tripped INTEGER NOT NULL) WITHOUT ROWID",
    );
    state.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS budget_reservations(id TEXT PRIMARY KEY,pool TEXT NOT NULL,day TEXT NOT NULL,amount INTEGER NOT NULL,expires INTEGER NOT NULL,burned INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID",
    );
  }
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (
      request.method !== "POST" ||
      url.origin !== "https://database-budget.internal" ||
      url.pathname !== "/budget"
    )
      return new Response(null, { status: 404 });
    const body = await request.text();
    if (body.length > 4096) return new Response(null, { status: 413 });
    let input: z.infer<typeof inputSchema>;
    try {
      input = inputSchema.parse(JSON.parse(body));
    } catch {
      return new Response(null, { status: 400 });
    }
    const config = databaseConfig(this.env),
      limits = poolLimits(config.limits),
      now = Date.now(),
      day = new Date(now).toISOString().slice(0, 10),
      sql = this.state.storage.sql;
    return this.state.storage.transactionSync(() => {
      for (const pool of ["ordinary", "recovery", "retention", "reads"] as const)
        sql.exec(
          "INSERT INTO budget_pools VALUES(?,?,0,0,0) ON CONFLICT(pool) DO UPDATE SET day=excluded.day,spent=0,held=0,tripped=0 WHERE budget_pools.day<>excluded.day",
          pool,
          day,
        );
      // Abandoned reservations stay charged; expiry never refunds an unknown commit.
      sql.exec(
        "UPDATE budget_pools SET spent=spent+COALESCE((SELECT SUM(amount) FROM budget_reservations r WHERE r.pool=budget_pools.pool AND r.day=? AND r.expires<=? AND r.burned=0),0),held=held-COALESCE((SELECT SUM(amount) FROM budget_reservations r WHERE r.pool=budget_pools.pool AND r.day=? AND r.expires<=? AND r.burned=0),0) WHERE EXISTS(SELECT 1 FROM budget_reservations r WHERE r.pool=budget_pools.pool AND r.day=? AND r.expires<=? AND r.burned=0)",
        day,
        now,
        day,
        now,
        day,
        now,
      );
      sql.exec(
        "UPDATE budget_reservations SET burned=1 WHERE day=? AND expires<=? AND burned=0",
        day,
        now,
      );
      // Retain the previous day for late in-flight results across UTC rollover.
      sql.exec(
        "DELETE FROM budget_reservations WHERE day<?",
        new Date(now - 86400000).toISOString().slice(0, 10),
      );
      // A mid-day pool split can leave the previous allocation already spent
      // today. Share only uncommitted rows until the next UTC reset.
      if (input.action === "status" || (input.action === "reserve" && (input.pool === "ordinary" || input.pool === "reads"))) {
        const over = sql.exec<{ spent: number }>(
          "SELECT spent FROM budget_pools WHERE pool='ordinary' AND spent>?", limits.ordinary,
        ).toArray()[0];
        if (over) {
          const reads = sql.exec<{ committed: number }>(
            "SELECT spent+held AS committed FROM budget_pools WHERE pool='reads'",
          ).one();
          const floor = Math.max(reads.committed, config.limits.reads_reservation_rows * 16);
          const transfer = Math.max(0, limits.reads - floor);
          limits.ordinary += transfer;
          limits.reads -= transfer;
        }
      }
      if (input.action === "status") {
        const pools = sql
          .exec<{ pool: string; spent: number; held: number; tripped: number }>(
            "SELECT pool,spent,held,tripped FROM budget_pools ORDER BY pool",
          )
          .toArray();
        return Response.json({
          mode: config.mode,
          provider: "d1",
          basis: "project_local_accounting",
          day,
          reset_at: dayNext(now),
          daily_write_rows: config.limits.daily_write_rows,
          headroom_percent: config.limits.headroom_percent,
          pools: pools.map((row) => ({
            ...row,
            tripped: !!row.tripped,
            limit: limits[row.pool as keyof typeof limits],
          })),
        });
      }
      if (input.action === "reserve") {
        const existing = sql
          .exec<{ pool: string; amount: number; expires: number }>(
            "SELECT pool,amount,expires FROM budget_reservations WHERE id=?",
            input.id,
          )
          .toArray()[0];
        if (existing)
          return existing.pool === input.pool
            ? Response.json(existing)
            : new Response(null, { status: 409 });
        const standard = config.limits[`${input.pool}_reservation_rows`];
        const amount = input.agentReport && input.pool === "ordinary"
          ? Math.min(standard, config.limits.agent_report_reservation_rows)
          : standard;
        const row = sql
          .exec<{ spent: number; held: number; tripped: number }>(
            "SELECT spent,held,tripped FROM budget_pools WHERE pool=?",
            input.pool,
          )
          .one();
        const count = sql
          .exec<{ n: number }>(
            "SELECT COUNT(*) n FROM budget_reservations WHERE day=? AND pool=?",
            day,
            input.pool,
          )
          .one().n;
        if (
          row.tripped ||
          row.spent + row.held + amount > limits[input.pool] ||
          count >= config.limits.max_pending_reservations
        )
          return new Response(null, { status: 429 });
        const expires = Math.min(
          now + config.limits.reservation_seconds * 1000,
          (Math.floor(now / 86400000) + 1) * 86400000,
        );
        sql.exec(
          "INSERT INTO budget_reservations(id,pool,day,amount,expires) VALUES(?,?,?,?,?)",
          input.id,
          input.pool,
          day,
          amount,
          expires,
        );
        sql.exec(
          "UPDATE budget_pools SET held=held+? WHERE pool=?",
          amount,
          input.pool,
        );
        return Response.json({ amount, expires });
      }
      const reservation = sql
        .exec<{ pool: string; amount: number; burned: number; day: string }>(
          "SELECT pool,amount,burned,day FROM budget_reservations WHERE id=?",
          input.id,
        )
        .toArray()[0];
      // Duplicate or late settlement never refunds a previously burned reservation.
      if (!reservation) return new Response(null, { status: 204 });
      const charged =
        input.uncertain || reservation.burned || reservation.day !== day
          ? Math.max(reservation.amount, input.actual)
          : input.actual;
      const previousCharge =
        reservation.day === day && reservation.burned ? reservation.amount : 0;
      const release =
        reservation.day === day && !reservation.burned ? reservation.amount : 0;
      sql.exec(
        "UPDATE budget_pools SET spent=spent+?,held=held-?,tripped=MAX(tripped,?) WHERE pool=?",
        charged - previousCharge,
        release,
        +(charged > reservation.amount),
        reservation.pool,
      );
      sql.exec("DELETE FROM budget_reservations WHERE id=?", input.id);
      return new Response(null, { status: 204 });
    });
  }
}
function dayNext(now: number) {
  return new Date((Math.floor(now / 86400000) + 1) * 86400000).toISOString();
}
