import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { AgentConfigRepository } from "../agent-configs.ts";
import { AppError } from "../../services/errors.ts";
const snapshot = z.object({
  id: z.string(),
  revision: z.number().int(),
  desired_revision: z.number().int(),
  nodes: z.array(
    z.object({
      node_id: z.string(),
      revision: z.number().int(),
      config_ciphertext: z.string(),
      member_ids: z.string(),
      inactive_members: z.number().int(),
      sharing_managed: z.number().int(),
      issued_certificate: z.string().nullable(),
    }),
  ),
});
export class PgAgentConfigs {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  snapshot: AgentConfigRepository["snapshot"] = async (hash) => {
    if (!/^[a-f0-9]{64}$/.test(hash))
      throw new AppError("authentication_required", 401, "机器凭证无效。");
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "agent_configuration_snapshot",
        { hash },
        z.unknown(),
      );
    else if (this.env.PG)
      raw = await this.env.PG.read(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT agent_configuration_snapshot_v1($1) AS result",
              [hash],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    if (
      z.object({ error: z.literal("authentication_required") }).safeParse(raw)
        .success
    )
      throw new AppError("authentication_required", 401, "机器凭证已失效。");
    const result = z.object({ data: snapshot }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "配置快照响应无效。",
      );
    return result.data.data;
  };
}
