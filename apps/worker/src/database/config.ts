import { z } from "@palsproxy/contracts";
import { AppError } from "../services/errors.ts";
import type { Bindings } from "../types.ts";
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const nonnegative = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const databaseLimitsSchema = z
  .object({
    maintenance_slot_seconds: positive.min(60).max(86400).default(300),
    background_batch_size: positive.max(16).default(1),
    daily_write_rows: positive.default(100000),
    daily_read_rows: positive.default(5000000),
    daily_requests: positive.default(100000),
    ledger_daily_write_rows: positive.default(100000),
    ledger_daily_requests: positive.default(100000),
    headroom_percent: z.number().int().min(0).max(90).default(20),
    retention_write_reserve: nonnegative.default(24576),
    reads_write_reserve: positive.default(13824),
    reads_reservation_rows: positive.max(100000).default(16),
    recovery_write_reserve: nonnegative.default(3000),
    read_reserve: nonnegative.default(500000),
    request_reserve: nonnegative.default(5000),
    agent_report_reservation_rows: positive.max(100000).default(128),
    ordinary_reservation_rows: positive.max(100000).default(1024),
    recovery_reservation_rows: positive.max(100000).default(128),
    retention_reservation_rows: positive.max(100000).default(512),
    reservation_seconds: positive.max(86400).default(300),
    max_pending_reservations: positive.max(10000).default(256),
    retention_batch_rows: positive.max(256).default(32),
    retention_scan_rows: positive.max(1024).default(128),
    retention_interval_seconds: positive.min(60).max(86400).default(900),
    retention_lease_seconds: positive.max(3600).default(60),
    heartbeat_delete_batch_rows: positive.max(1000).default(64),
    reference_agent_daily_writes: positive.default(12772),
    reference_agent_daily_reads: positive.default(500000),
    reference_agent_daily_requests: positive.default(5000),
    agent_limit: nonnegative.nullable().default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    const usable = Math.floor(
      (v.daily_write_rows * (100 - v.headroom_percent)) / 100,
    );
    if (v.retention_write_reserve + v.recovery_write_reserve >= usable)
      ctx.addIssue({
        code: "custom",
        message: "Reserved pools must leave an ordinary budget",
      });
    if (v.retention_scan_rows < v.retention_batch_rows)
      ctx.addIssue({
        code: "custom",
        message: "Scan must cover the cleanup batch",
      });
    for (const [pool, capacity, reservation] of [
      [
        "ordinary",
        usable - v.retention_write_reserve - v.recovery_write_reserve - v.reads_write_reserve,
        v.ordinary_reservation_rows,
      ],
      ["reads", v.reads_write_reserve, v.reads_reservation_rows],
      ["recovery", v.recovery_write_reserve, v.recovery_reservation_rows],
      ["retention", v.retention_write_reserve, v.retention_reservation_rows],
    ] as const)
      if (capacity < reservation)
        ctx.addIssue({
          code: "custom",
          message: `${pool} reservation exceeds its pool`,
        });
    // Conservative configuration envelope, including index/receipt allowance.
    // Actual row cost still requires target-runtime measurement.
    if (
      v.retention_reservation_rows <
      6 * v.retention_batch_rows + 4 * v.heartbeat_delete_batch_rows + 16
    )
      ctx.addIssue({
        code: "custom",
        message: "Retention reservation is too small for configured batches",
      });
  });
export type DatabaseLimits = z.infer<typeof databaseLimitsSchema>;
export type BudgetPool = "reads" | "ordinary" | "recovery" | "retention";
let cached:
  | {
      key: string;
      value: {
        readonly provider: "d1"|"postgres";
        readonly mode: "off" | "enforce";
        readonly limits: DatabaseLimits;
      };
    }
  | undefined;
export function databaseConfig(env: Bindings) {
  const key = JSON.stringify([
    env.DATABASE_PROVIDER,
    env.DATABASE_WRITE_BUDGET_MODE,
    env.DATABASE_LIMITS_JSON,
    env.POSTGRES_FEATURE_SET,
  ]);
  if (cached?.key === key) return cached.value;
  try {
    const provider = env.DATABASE_PROVIDER ?? "d1";
    if (provider !== "d1" && provider !== "postgres") throw Error("unsupported provider");
    if(provider === "postgres" && env.POSTGRES_FEATURE_SET !== "identity-preview") throw Error("PostgreSQL feature set is not ready");
    const mode = env.DATABASE_WRITE_BUDGET_MODE ?? "off";
    if (mode !== "off" && mode !== "enforce")
      throw Error("invalid budget mode");
    if(provider === "postgres" && mode !== "off") throw Error("D1 row quota guard cannot meter PostgreSQL");
    const limits = databaseLimitsSchema.parse(
      JSON.parse(env.DATABASE_LIMITS_JSON ?? "{}"),
    );
    const value = { provider, mode, limits: Object.freeze(limits) } as const;
    cached = { key, value };
    return value;
  } catch {
    throw new AppError(
      "database_configuration_invalid",
      503,
      "数据库部署参数无效或后端尚未实现。",
    );
  }
}
export function poolLimits(limits: DatabaseLimits) {
  return {
    ordinary:
      Math.floor(
        (limits.daily_write_rows * (100 - limits.headroom_percent)) / 100,
      ) -
      limits.retention_write_reserve -
      limits.recovery_write_reserve - limits.reads_write_reserve,
    reads: limits.reads_write_reserve,
    recovery: limits.recovery_write_reserve,
    retention: limits.retention_write_reserve,
  };
}
