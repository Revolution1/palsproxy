import { agentExchangeResponseSchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { AgentTelemetryService } from "./agent-telemetry.ts";
import { AgentConfigService } from "./agent-configs.ts";
import { AppError } from "./errors.ts";
import { readAgentTaskHints } from "../repositories/agent-task-hints-store.ts";
export class AgentExchangeService {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async receive(
    authorization: string | undefined,
    input: unknown,
    observed_region?: string,
    observed_ip?: string,
  ) {
    const { report, hash, repo, identity } = await new AgentTelemetryService(
      this.env,
    ).admit(authorization, input);
    const configs = new AgentConfigService(this.env);
    const heartbeat = { ...report.heartbeat, observed_region, observed_ip };
    let configuration = await configs.readForExchange(authorization, { hash, machine_id: identity.machine_id });
    let matching =
      report.presence?.applied_revision === configuration.revision
        ? report.presence
        : undefined;
    let result;
    try {
      result = await repo.receive(
        hash,
        heartbeat,
        new Date().toISOString(),
        matching,
      );
    } catch (error) {
      // The machine can change between reading the snapshot and committing
      // presence. Only a strictly newer configuration supersedes this sample.
      if (
        !matching ||
        !(error instanceof AppError) ||
        error.code !== "presence_conflict"
      )
        throw error;
      configuration = await configs.readForExchange(authorization);
      if (configuration.revision <= matching.applied_revision) throw error;
      matching = undefined;
      result = await repo.receive(hash, heartbeat);
    }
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
