import { z } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import type { Database } from "../database/port.ts";

import { AppError } from "../services/errors.ts";

const columns = {
  builds: "daily_builds",
  fetches: "daily_fetches",
  scripts: "daily_scripts",
  requests: "daily_requests",
} as const;
export type UsageMetric = keyof typeof columns;

/** Shared atomic admission; callers must authenticate and validate work first.
 * Counts admitted attempts, not successes or provider billing. No refund on failure.
 */
export class UsageBudgetRepository {
  readonly db: Database;
  constructor(db?: Database) {
    if (!db)
      throw new AppError("storage_unavailable", 503, "用量计数存储不可用。");
    this.db = db;
  }

  resourceGuard(owner: string, kind: "sources" | "subscriptions") {
    const id = crypto.randomUUID();
    const filter =
      kind === "sources" ? " AND kind<>'managed' AND deleted_at IS NULL" : "";
    return [
      this.db
        .prepare(
          `INSERT INTO usage_resource_guards(id,ok) SELECT ?,CASE WHEN (SELECT COUNT(*) FROM ${kind} WHERE owner_id=?${filter})<(SELECT ${kind}_per_member FROM usage_policy WHERE id=1) THEN 1 ELSE 0 END`,
        )
        .bind(id, owner),
      this.db.prepare("DELETE FROM usage_resource_guards WHERE id=?").bind(id),
    ];
  }

  async admit(metric: UsageMetric) {
    const column = columns[metric];
    if (!column) throw new Error("Unknown usage metric");
    // Database time avoids a stale process clock assigning requests to an old UTC day.
    const result = await this.db
      .prepare(
        `INSERT INTO usage_daily(day,metric,admitted)
       SELECT CAST(unixepoch()/86400 AS INTEGER),?,1 FROM usage_policy WHERE id=1
       ON CONFLICT(day,metric) DO UPDATE SET admitted=admitted+1
       WHERE admitted<(SELECT ${column} FROM usage_policy WHERE id=1)
       RETURNING admitted`,
      )
      .bind(metric)
      .all<{ admitted: number }>();
    if (!result.results.length)
      throw new AppError(
        "usage_budget_exceeded",
        429,
        "站点当日用量预算已达到上限。",
        false,
      );
    return result.results[0]!.admitted;
  }
}

/** Internal admission only: business entry points authorize before charging work.
 * RPC is restricted to the deployment service credential, never public clients.
 */
export function usageBudgetStore(
  env: Bindings,
): Pick<UsageBudgetRepository, "admit"> {
  if (env.DATABASE_PROVIDER !== "postgres")
    return new UsageBudgetRepository(env.DB);
  return {
    async admit(metric: UsageMetric) {
      if (!Object.hasOwn(columns, metric))
        throw new Error("Unknown usage metric");
      let raw: unknown;
      if (env.PG_IDENTITY_RPC)
        raw = await env.PG_IDENTITY_RPC.call(
          "usage_admit",
          { metric },
          z.unknown(),
        );
      else if (env.PG)
        raw = await env.PG.transaction(
          async (tx) =>
            (
              await tx.first<{ result: unknown }>(
                "SELECT usage_admit_v1($1::jsonb) AS result",
                [JSON.stringify({ metric })],
              )
            )?.result,
        );
      else
        throw new AppError("storage_unavailable", 503, "用量计数存储不可用。");
      const failure = z
        .object({ error: z.literal("usage_budget_exceeded") })
        .safeParse(raw);
      if (failure.success)
        throw new AppError(
          "usage_budget_exceeded",
          429,
          "站点当日用量预算已达到上限。",
          false,
        );
      const parsed = z
        .object({ data: z.number().int().positive().safe() })
        .safeParse(raw);
      if (!parsed.success)
        throw new AppError(
          "database_operation_failed",
          503,
          "用量计数响应无效。",
        );
      return parsed.data.data;
    },
  };
}
