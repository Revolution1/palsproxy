import { z } from "zod";
export const agentCapacitySchema = z
  .object({
    database_budget_enabled: z.boolean(),
    reference_daily_ledger_write_rows: z.number().int().nonnegative(),
    reference_daily_ledger_requests: z.number().int().nonnegative(),
    profile: z.enum(["free", "paid", "unconfigured"]),
    basis: z.enum(["daily_quota_estimate", "configured_limit"]),
    paired_agents: z.number().int().nonnegative(),
    reserved_agents: z.number().int().nonnegative(),
    recommended_max_agents: z.number().int().nonnegative().nullable(),
    remaining_agents: z.number().int().nonnegative().nullable(),
    reference_daily_write_rows: z.number().int().positive(),
    reference_daily_read_rows: z.number().int().positive(),
    reference_daily_requests: z.number().int().positive(),
    fixed_daily_read_reserve: z.number().int().nonnegative(),
    fixed_daily_request_reserve: z.number().int().nonnegative(),
    fixed_daily_write_reserve: z.number().int().nonnegative(),
    headroom_percent: z.number().int(),
    reference_nodes_per_agent: z.literal(1),
    reference_members_per_node: z.literal(4),
    workload_exceeds_reference: z.boolean(),
  })
  .strict();

// Daily quota envelope for one Trojan node / four members at default cadence.
// Measured steady paths plus 100 startup/event rows per Agent. Fixed reserve
// includes a reference allowance of 256 cleanup writes per 15-minute pass.
// Runtime admission and DO overhead are configured by the Worker, not this default.
// Local D1 measurements support writes; other reserves are planning allowances.
export const agentDailyBudget = {
  // Allow every 5-minute empty poll even when task hints would suppress it.
  writes: 5 * 1440 + (8 + 2 + 2 + 2) * 288 + 1440 + 100,
  reads: 500000,
  requests: 5000,
  reserve: { writes: 3000 + 256 * 96, reads: 500000, requests: 5000 },
  free: { writes: 100000, reads: 5000000, requests: 100000 },
  headroomPercent: 20,
} as const;
export const estimatedFreeAgentLimit = Math.max(
  0,
  Math.min(
    ...(["writes", "reads", "requests"] as const).map((k) =>
      Math.floor(
        (agentDailyBudget.free[k] *
          (1 - agentDailyBudget.headroomPercent / 100) -
          agentDailyBudget.reserve[k]) /
          agentDailyBudget[k],
      ),
    ),
  ),
);
