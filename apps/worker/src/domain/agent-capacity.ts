import { databaseConfig } from "../database/config.ts";
import type { Bindings } from "../types.ts";
import {
  agentDailyBudget,
  estimatedFreeAgentLimit,
} from "@palsproxy/contracts";
export const agentReferenceDailyWrites = agentDailyBudget.writes;
export const fixedDailyWriteReserve = agentDailyBudget.reserve.writes;
export const freeAgentLimit = estimatedFreeAgentLimit;
export function budgetProfile(env: Bindings) {
  return env.DEPLOYMENT_RESOURCE_PROFILE === "free"
    ? "free"
    : env.DEPLOYMENT_RESOURCE_PROFILE === "paid"
      ? "paid"
      : "unconfigured";
}
export function agentSlotLimit(env: Bindings) {
  const config = databaseConfig(env),
    v = config.limits;
  if (budgetProfile(env) !== "free") return v.agent_limit;
  const cap = Math.max(
    0,
    Math.min(
      ...(config.mode === "enforce"
        ? [
            Math.floor(
              ((v.ledger_daily_write_rows * (100 - v.headroom_percent)) / 100 -
                4 * v.request_reserve) /
                (4 * v.reference_agent_daily_requests),
            ),
            Math.floor(
              ((v.ledger_daily_requests * (100 - v.headroom_percent)) / 100 -
                2 * v.request_reserve) /
                (2 * v.reference_agent_daily_requests),
            ),
          ]
        : []),
      Math.floor(
        ((v.daily_write_rows * (100 - v.headroom_percent)) / 100 -
          v.retention_write_reserve -
          v.recovery_write_reserve) /
          v.reference_agent_daily_writes,
      ),
      Math.floor(
        ((v.daily_read_rows * (100 - v.headroom_percent)) / 100 -
          v.read_reserve) /
          v.reference_agent_daily_reads,
      ),
      Math.floor(
        ((v.daily_requests * (100 - v.headroom_percent)) / 100 -
          v.request_reserve) /
          v.reference_agent_daily_requests,
      ),
    ),
  );
  return v.agent_limit === null ? cap : Math.min(v.agent_limit, cap);
}
// Reservations expire; offline paired machines continue to consume slots until revoked.
export const agentSlotsSQL = `SELECT COUNT(*) AS used FROM machines slot JOIN members owner ON owner.id=slot.owner_id WHERE owner.status='active' AND slot.id<>? AND (slot.enrollment_state='paired' OR (slot.enrollment_state='pending' AND EXISTS(SELECT 1 FROM machine_enrollments e WHERE e.machine_id=slot.id AND e.consumed_at IS NULL AND e.revoked_at IS NULL AND e.expires_at>?)))`;
