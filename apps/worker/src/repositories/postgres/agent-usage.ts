import type { Bindings } from "../../types.ts";
import { agentUsageAcknowledgementSchema, z } from "@palsproxy/contracts";
import {
  prepareUsageBatch,
  type AgentUsageRepository,
} from "../agent-usage.ts";
import { PgHeartbeat } from "./heartbeat.ts";
import { digest } from "../../services/setup.ts";
import { AppError } from "../../services/errors.ts";

export class PgAgentUsage {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  machineIdentity(tokenHash: string) {
    return new PgHeartbeat(this.env).machineIdentity(tokenHash);
  }
  receive: AgentUsageRepository["receive"] = async (
    tokenHash,
    input,
    receivedAt = new Date().toISOString(),
  ) => {
    const { batch, now, sampleOrder } = prepareUsageBatch(
      tokenHash,
      input,
      receivedAt,
    );
    const payload = {
      token_hash: tokenHash,
      batch,
      sample_order: sampleOrder,
      payload_hash: await digest(JSON.stringify(batch)),
      received_at: new Date(now).toISOString(),
    };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "agent_usage_receive",
        payload,
        z.unknown(),
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT agent_usage_receive_v1($1::jsonb) AS result",
              [JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum(["authentication_required", "usage_batch_conflict"]),
      })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "authentication_required" ? 401 : 409,
        "用量批次与授权或历史内容不一致。",
      );
    const result = z
      .object({ data: agentUsageAcknowledgementSchema })
      .safeParse(raw);
    if (!result.success)
      throw new AppError("database_operation_failed", 503, "用量响应无效。");
    return result.data.data;
  };
}
