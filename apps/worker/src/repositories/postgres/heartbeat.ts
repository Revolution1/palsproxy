import { presenceSummary } from "../../domain/presence-summary.ts";
import {
  z,
  machineHeartbeatSchema,
  agentPresenceSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { HeartbeatStore } from "../heartbeat-store.ts";
import { AppError } from "../../services/errors.ts";
export class PgHeartbeat implements HeartbeatStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: "machine_identity" | "machine_heartbeat",
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(action, input, z.unknown());
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              action === "machine_identity"
                ? "SELECT jsonb_build_object('data',(SELECT to_jsonb(i) FROM machine_identity_v1($1) i)) AS result"
                : "SELECT machine_heartbeat_v1($1::jsonb) AS result",
              [
                action === "machine_identity"
                  ? input.token_hash
                  : JSON.stringify(input),
              ],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({
        error: z.enum([
          "invalid_input",
          "authentication_required",
          "presence_conflict",
        ]),
      })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "invalid_input"
          ? 400
          : error.data.error === "presence_conflict"
            ? 409
            : 401,
        "机器上报无效或凭据已撤销。",
      );
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "机器上报响应无效。",
      );
    return result.data.data;
  }
  machineIdentity: HeartbeatStore["machineIdentity"] = (token_hash) =>
    /^[a-f0-9]{64}$/.test(token_hash)
      ? this.call(
          "machine_identity",
          { token_hash },
          z
            .object({
              credential_id: z.string(),
              machine_id: z.string(),
              owner_id: z.string(),
            })
            .nullable(),
        )
      : Promise.resolve(null);
  receive: HeartbeatStore["receive"] = async (
    token_hash,
    input,
    receivedAt = new Date().toISOString(),
    presence,
  ) => {
    const report = machineHeartbeatSchema.parse(input);
    if (
      !/^[a-f0-9]{64}$/.test(token_hash) ||
      !z.iso.datetime({ offset: true }).safeParse(receivedAt).success
    )
      throw new AppError("invalid_input", 400, "心跳参数无效。");
    const parsed = presence ? agentPresenceSchema.parse(presence) : undefined;
    const normalized = parsed
      ? {
          ...parsed,
          nodes: [...parsed.nodes]
            .sort((a, b) => a.node_id.localeCompare(b.node_id))
            .map((n) => ({
              ...n,
              members: [...n.members].sort((a, b) =>
                a.member_id.localeCompare(b.member_id),
              ),
            })),
        }
      : undefined;
    return this.call(
      "machine_heartbeat",
      {
        token_hash,
        report,
        received_at: new Date(receivedAt).toISOString(),
        presence: normalized,
        presence_summary: normalized ? presenceSummary(normalized) : undefined,
      },
      z.object({ accepted: z.boolean() }),
    );
  };
}
