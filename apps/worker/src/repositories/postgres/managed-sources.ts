import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import {
  managedGuardSchema,
  type ManagedSourceRepository,
} from "../managed-sources.ts";
import type { ReadPrincipal } from "../../services/principal.ts";
import { AppError } from "../../services/errors.ts";
export class PgManagedSources {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action:
      | "managed_source_snapshot"
      | "managed_source_assert"
      | "managed_source_follow",
    principal: ReadPrincipal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(action, payload, z.unknown());
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              action === "managed_source_follow"
                ? "SELECT managed_source_follow_v1($1::jsonb) AS result"
                : "SELECT managed_source_v1($1,$2::jsonb) AS result",
              action === "managed_source_follow"
                ? [JSON.stringify(payload)]
                : [action, JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failed = z
      .object({
        error: z.enum([
          "not_found",
          "managed_source_changed",
          "node_configuration_unavailable",
        ]),
      })
      .safeParse(raw);
    if (failed.success)
      throw new AppError(
        failed.data.error,
        failed.data.error === "not_found" ? 404 : 409,
        "节点授权、配置或运行状态已改变，请刷新。",
      );
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "自建来源响应无效。",
      );
    return parsed.data.data;
  }
  managedSnapshot: ManagedSourceRepository["managedSnapshot"] = (
    p,
    id,
    accessMode,
  ) => {
    if (!z.uuid().safeParse(id).success)
      throw new AppError("invalid_input", 400, "来源 ID 无效。");
    return this.call(
      "managed_source_snapshot",
      p,
      {
        id,
        ...(accessMode === "member_catalog" ? { member_catalog: true } : {}),
      },
      z.object({
        source: z.object({ id: z.string(), revision: z.number().int() }),
        nodes: z
          .array(
            z.object({
              node_id: z.string(),
              name: z.string(),
              machine_id: z.string(),
              machine_revision: z.number().int(),
              desired_revision: z.number().int(),
              revision: z.number().int(),
              observed_region: z.string().nullable().optional(),
              config_ciphertext: z.string(),
              member_ids: z.string(),
            }),
          )
          .max(100),
      }),
    );
  };
  follow: ManagedSourceRepository["follow"] = async (principal, expected) => {
    await this.call(
      "managed_source_follow",
      principal,
      { expected: managedGuardSchema.parse(expected) },
      z.null(),
    );
  };
  assertCurrent: ManagedSourceRepository["assertCurrent"] = async (
    p,
    expected,
    now = Date.now(),
  ) => {
    const parsed = managedGuardSchema.safeParse(expected);
    if (
      !parsed.success ||
      !Number.isSafeInteger(now) ||
      now < 0 ||
      now > 8640000000000000
    )
      throw new AppError("invalid_input", 400, "来源版本校验无效。");
    await this.call(
      "managed_source_assert",
      p,
      { expected: parsed.data, now },
      z.null(),
    );
  };
}
