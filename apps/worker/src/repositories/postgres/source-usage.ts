import {
  z,
  sourceUsageResponseSchema,
  sourceUsageBatchResponseSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { SourceUsageStore } from "../source-usage-store.ts";
import { AppError } from "../../services/errors.ts";
export class PgSourceUsage implements SourceUsageStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: "source_usage_list" | "source_usage_summaries",
    p: Principal,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const payload = { ...input, principal: p };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        p.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT source_usage_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(payload)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum([
          "forbidden",
          "not_found",
          "revision_conflict",
          "invalid_input",
          "storage_unavailable",
          "database_feature_unavailable",
        ]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "not_found"
            ? 404
            : code === "revision_conflict"
              ? 409
              : code === "invalid_input"
                ? 400
                : 503,
        "来源用量或访问权限已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "来源用量响应无效。",
      );
    return result.data.data;
  }
  summaries: SourceUsageStore["summaries"] = (p, sources) =>
    this.call(
      "source_usage_summaries",
      p,
      { sources },
      sourceUsageBatchResponseSchema,
    );
  listDistribution: SourceUsageStore["listDistribution"] = (
    p,
    id,
    cursor = "",
  ) =>
    this.call(
      "source_usage_list",
      p,
      { id, cursor },
      sourceUsageResponseSchema,
    );
}
