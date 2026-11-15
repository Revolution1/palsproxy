import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { PgHeartbeat } from "./heartbeat.ts";
import { presenceSummary } from "../../domain/presence-summary.ts";
import {
  prepareAgentPresence,
  type AgentPresenceRepository,
} from "../agent-presence.ts";
import { AppError } from "../../services/errors.ts";
export class PgAgentPresence {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  machineIdentity(hash: string) {
    return new PgHeartbeat(this.env).machineIdentity(hash);
  }
  receive: AgentPresenceRepository["receive"] = async (
    hash,
    input,
    now = Date.now(),
  ) => {
    const { normalized } = prepareAgentPresence(hash, input, now);
    const payload = {
      hash,
      presence: normalized,
      summary: presenceSummary(normalized),
      received: new Date(now).toISOString(),
    };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "agent_presence_receive",
        payload,
        z.unknown(),
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT agent_presence_receive_v1($1::jsonb) AS result",
              [JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum(["authentication_required", "presence_conflict"]),
      })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "authentication_required" ? 401 : 409,
        "在线快照与当前节点状态不一致。",
      );
    const parsed = z
      .object({ data: z.object({ ok: z.literal(true) }) })
      .safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "在线快照响应无效。",
      );
    return parsed.data.data;
  };
}
