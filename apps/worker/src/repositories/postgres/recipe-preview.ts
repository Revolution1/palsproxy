import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { RecipePreviewStore } from "../recipe-preview-store.ts";
import { AppError } from "../../services/errors.ts";
export class PgRecipePreview implements RecipePreviewStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  assertCurrent: RecipePreviewStore["assertCurrent"] = async (
    principal,
    id,
    version,
    sources,
    managed,
    script,
  ) => {
    const input = { principal, id, version, sources, managed, script };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "recipe_preview_assert",
        input,
        z.unknown(),
        principal.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT recipe_preview_v1($1::jsonb) AS result",
              [JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum(["revision_conflict", "database_feature_unavailable"]),
      })
      .safeParse(raw);
    if (failure.success)
      throw new AppError(
        failure.data.error,
        failure.data.error === "revision_conflict" ? 409 : 503,
        "编排或来源权限已改变。",
      );
    if (!z.object({ data: z.null() }).safeParse(raw).success)
      throw new AppError(
        "database_operation_failed",
        503,
        "试运行校验响应无效。",
      );
  };
}
