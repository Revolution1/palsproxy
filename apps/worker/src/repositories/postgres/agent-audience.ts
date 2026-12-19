import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import { AppError } from "../../services/errors.ts";
import {
  changeSchema,
  type AgentAudienceRepository,
} from "../agent-audience.ts";
export class PgAgentAudience implements Pick<
  AgentAudienceRepository,
  "apply" | "assertCurrent"
> {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action:
      "managed_audience" | "agent_audience_apply" | "agent_audience_assert",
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
              "SELECT agent_audience_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const error = z
      .object({ error: z.enum(["invalid_input", "revision_conflict"]) })
      .safeParse(raw);
    if (error.success)
      throw new AppError(
        error.data.error,
        error.data.error === "invalid_input" ? 400 : 409,
        "节点身份或权限已改变，请重试。",
      );
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "节点成员响应无效。",
      );
    return result.data.data;
  }
  async desiredMembers(node_id: string) {
    if (!z.uuid().safeParse(node_id).success)
      throw new AppError("invalid_input", 400, "节点 ID 无效。");
    const ids = await this.call(
      "managed_audience",
      { node_id },
      z.array(z.string()),
    );
    if (ids.length > 1000)
      throw new AppError("node_member_limit", 409, "节点使用成员超过限制。");
    return ids;
  }
  assertCurrent: AgentAudienceRepository["assertCurrent"] = async (
    hash,
    machine_id,
    revision,
    audiences,
    metadata = [],
    desired_revision,
  ) => {
    await this.call(
      "agent_audience_assert",
      { hash, machine_id, revision, audiences, metadata, desired_revision },
      z.null(),
    );
  };
  apply: AgentAudienceRepository["apply"] = async (
    hash,
    machine_id,
    revision,
    changes,
  ) => {
    const parsed = z.array(changeSchema).min(1).max(100).safeParse(changes);
    if (
      !/^[a-f0-9]{64}$/.test(hash) ||
      !z.uuid().safeParse(machine_id).success ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      revision >= Number.MAX_SAFE_INTEGER ||
      !parsed.success ||
      new Set(changes.map((c) => c.node_id)).size !== changes.length
    )
      throw new AppError("invalid_input", 400, "节点身份更新无效。");
    await this.call(
      "agent_audience_apply",
      {
        hash,
        machine_id,
        revision,
        changes: parsed.data.map((c) => ({
          ...c,
          audit_id: crypto.randomUUID(),
        })),
      },
      z.null(),
    );
  };
}
