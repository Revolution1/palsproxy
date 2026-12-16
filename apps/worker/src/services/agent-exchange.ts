import { agentExchangeResponseSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AgentTelemetryService } from "./agent-telemetry.ts";
import { AgentConfigService } from "./agent-configs.ts";
import { readAgentTaskHints } from "../repositories/agent-task-hints-store.ts";
export class AgentExchangeService {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async receive(authorization: string | undefined, input: unknown, observed_region?: string, observed_ip?: string) {
    const { report, hash, repo } = await new AgentTelemetryService(
      this.env,
    ).admit(authorization, input);
    const configuration = await new AgentConfigService(
      this.env,
    ).readForExchange(authorization);
    const matching =
      report.presence?.applied_revision === configuration.revision
        ? report.presence
        : undefined;
    const result = await repo.receive(
      hash,
      { ...report.heartbeat, observed_region, observed_ip },
      new Date().toISOString(),
      matching,
    );
    const presence_status = !report.presence
      ? "not_reported"
      : !result.accepted
        ? "ignored"
        : matching
          ? "accepted"
          : "configuration_changed";
    const tasks = await readAgentTaskHints(
      this.env,
      hash,
      configuration.machine_id,
    );
    return agentExchangeResponseSchema.parse({
      ...result,
      presence_status,
      configuration,
      tasks,
    });
  }
}
