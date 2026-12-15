import { pgAgentCapacity } from "../repositories/postgres/agent-capacity.ts";
import { machineEnrollmentStore } from "../repositories/machine-enrollment-store.ts";
import { databaseConfig } from "../database/config.ts";
import { AgentCapacityRepository } from "../repositories/agent-capacity.ts";
import { agentCapacitySchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { agentSlotLimit, budgetProfile } from "../domain/agent-capacity.ts";
import { AppError } from "./errors.ts";
export class AgentCapacityService {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async read() {
    const stats =
      this.env.DATABASE_PROVIDER === "postgres"
        ? await pgAgentCapacity(this.env)
        : null;
    const repo = stats ? null : new AgentCapacityRepository(this.env.DB);
    const row = stats ?? (await repo!.counts()),
      over = stats ? stats.over : await repo!.overReference();
    const config = databaseConfig(this.env),
      limits = config.limits;
    const cap = agentSlotLimit(this.env),
      paired = row?.paired ?? 0,
      reserved = row?.reserved ?? 0;
    return agentCapacitySchema.parse({
      profile: budgetProfile(this.env),
      database_budget_enabled: config.mode === "enforce",
      reference_daily_ledger_write_rows:
        config.mode === "enforce"
          ? 4 * limits.reference_agent_daily_requests
          : 0,
      reference_daily_ledger_requests:
        config.mode === "enforce"
          ? 2 * limits.reference_agent_daily_requests
          : 0,
      basis: config.provider === "postgres" ? "configured_limit" : "daily_quota_estimate",
      paired_agents: paired,
      reserved_agents: reserved,
      recommended_max_agents: cap,
      remaining_agents:
        cap === null ? null : Math.max(0, cap - paired - reserved),
      reference_daily_write_rows: limits.reference_agent_daily_writes,
      fixed_daily_write_reserve:
        limits.retention_write_reserve + limits.recovery_write_reserve,
      reference_daily_read_rows: limits.reference_agent_daily_reads,
      reference_daily_requests: limits.reference_agent_daily_requests,
      fixed_daily_read_reserve: limits.read_reserve,
      fixed_daily_request_reserve: limits.request_reserve,
      headroom_percent: limits.headroom_percent,
      reference_nodes_per_agent: 1,
      reference_members_per_node: 4,
      workload_exceeds_reference: !!over,
    });
  }
  async assertSlot(machine: string) {
    const cap = agentSlotLimit(this.env);
    if (cap === null) return;
    const count = await machineEnrollmentStore(this.env).used(
      machine,
      Math.floor(Date.now() / 1000),
    );
    if ((count ?? 0) >= cap)
      throw new AppError(
        "agent_capacity_exceeded",
        409,
        "部署预算允许的 Agent 名额已用完。",
      );
  }
}
