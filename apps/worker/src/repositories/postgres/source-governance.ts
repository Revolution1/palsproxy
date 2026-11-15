import { z, managedSourceListSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { SourceGovernanceStore } from "../source-governance-store.ts";
import { AppError } from "../../services/errors.ts";
export class PgSourceGovernance implements SourceGovernanceStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: "source_governance_list" | "source_governance_update",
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
              "SELECT source_governance_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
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
          "database_feature_unavailable",
          "source_kind_mismatch",
          "source_quarantined",
          "source_governance_review_required",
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
            : code === "database_feature_unavailable"
              ? 503
              : [
                    "revision_conflict",
                    "source_quarantined",
                    "source_governance_review_required",
                  ].includes(code)
                ? 409
                : 400,
        "来源或引用已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "来源生命周期响应无效。",
      );
    return result.data.data;
  }
  listManaged: SourceGovernanceStore["listManaged"] = (
    p,
    cursor = "",
    q = "",
    state = "",
    attention = "",
    source_id = "",
  ) =>
    this.call(
      "source_governance_list",
      p,
      { cursor, q, state, attention, source_id },
      managedSourceListSchema,
    );
  govern: SourceGovernanceStore["govern"] = async (p, id, revision, input) => {
    await this.call(
      "source_governance_update",
      p,
      { id, revision, input, audit_id: crypto.randomUUID() },
      z.null(),
    );
  };
}
