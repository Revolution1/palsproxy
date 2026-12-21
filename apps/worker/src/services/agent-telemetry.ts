import { agentTelemetrySchema } from "@palsproxy/contracts";
import type { Bindings } from "../types.ts";
import { heartbeatStore } from "../repositories/heartbeat-store.ts";
import { agentConfigStores } from "../repositories/agent-config-store.ts";
import { authStore } from "../repositories/identity.ts";
import { AppError } from "./errors.ts";
import { digest } from "./setup.ts";
// Matching heartbeat and presence commit in one immutable observation.
export class AgentTelemetryService {
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async admit(authorization: string | undefined, input: unknown) {
    if (!authorization || !/^Bearer pm_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效机器凭证。");
    const parsed = agentTelemetrySchema.safeParse(input);
    if (!parsed.success)
      throw new AppError("invalid_input", 400, "上报内容无效。");
    if (
      new TextEncoder().encode(JSON.stringify(parsed.data.heartbeat)).length >
      4096
    )
      throw new AppError("request_too_large", 413, "心跳请求过大。");
    const hash = await digest(authorization.slice(7)),
      repo = heartbeatStore(this.env),
      identity = await repo.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    await authStore(this.env).limit(
      await digest("machine-heartbeat:" + identity.machine_id),
      Math.floor(Date.now() / 1000),
      60,
      12,
    );
    return { report: parsed.data, hash, repo, identity };
  }
  async receive(
    authorization: string | undefined,
    input: unknown,
    observed_region?: string,
    observed_ip?: string,
  ) {
    const { report, hash, repo } = await this.admit(authorization, input);
    try {
      return await repo.receive(
        hash,
        { ...report.heartbeat, observed_region, observed_ip },
        new Date().toISOString(),
        report.presence,
      );
    } catch (error) {
      // Certificate selection or a new grant can supersede a revision between
      // exchange and the immediate ACK. The rejected transaction wrote nothing.
      if (
        error instanceof AppError &&
        error.code === "presence_conflict" &&
        report.presence
      ) {
        const current = await agentConfigStores(this.env).repo.snapshot(hash);
        if (current.desired_revision > report.presence.applied_revision)
          return { accepted: false };
      }
      throw error;
    }
  }
}
