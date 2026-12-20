import {refreshPeriods} from "../repositories/subscription-period.ts";
import { PgAgentUsage } from "../repositories/postgres/agent-usage.ts";
import { authStore } from "../repositories/identity.ts";
import type { Bindings } from "../types.ts";
import { AgentUsageRepository } from "../repositories/agent-usage.ts";
import { digest } from "./setup.ts";
import { AppError } from "./errors.ts";
export class AgentUsageService {
  private repo: Pick<AgentUsageRepository, "machineIdentity" | "receive">;
  private env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
    this.repo =
      env.DATABASE_PROVIDER === "postgres"
        ? new PgAgentUsage(env)
        : new AgentUsageRepository(env.DB);
  }
  async receive(authorization: string | undefined, input: unknown) {
    if (!authorization || !/^Bearer pm_[a-f0-9]{64}$/.test(authorization))
      throw new AppError("authentication_required", 401, "需要有效机器凭证。");
    const hash = await digest(authorization.slice(7)),
      identity = await this.repo.machineIdentity(hash);
    if (!identity)
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    await authStore(this.env).limit(
      await digest("machine-usage:" + identity.machine_id),
      Math.floor(Date.now() / 1000),
      60,
      600,
    );
    await refreshPeriods(this.env);
    return this.repo.receive(hash, input);
  }
}
