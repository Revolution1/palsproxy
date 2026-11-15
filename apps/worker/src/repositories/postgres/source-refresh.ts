import { z, keyPolicySchema, keyScopeSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SourceRefreshStore } from "../source-refresh-store.ts";
import { AppError } from "../../services/errors.ts";
const integer = z.number().int().safe();
const actorSchema = z.object({
  kind: z.literal("source_refresh"),
  id: z.string(),
  authority: z.object({
    kind: z.literal("source_refresh"),
    source_id: z.string(),
    owner_id: z.string(),
    generation: integer,
    owner_epoch: integer,
    revision: integer,
  }),
  key: z
    .object({
      key_id: z.string(),
      hash: z.string(),
      scopes: z.array(keyScopeSchema),
      policy: keyPolicySchema,
    })
    .optional(),
});
export class PgSourceRefresh implements SourceRefreshStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action:
      | "source_refresh_actor"
      | "source_refresh_dispatch"
      | "source_refresh_invalidate",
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
              "SELECT source_refresh_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({ error: z.enum(["revision_conflict", "invalid_input"]) })
      .safeParse(raw);
    if (failure.success)
      throw new AppError(
        failure.data.error,
        failure.data.error === "revision_conflict" ? 409 : 400,
        "来源或周期委托已改变。",
      );
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "周期刷新响应无效。",
      );
    return result.data.data;
  }
  actor: SourceRefreshStore["actor"] = (source_id, generation) =>
    this.call("source_refresh_actor", { source_id, generation }, actorSchema);
  dispatchDue: SourceRefreshStore["dispatchDue"] = (_now, limit = 10) =>
    this.call(
      "source_refresh_dispatch",
      { limit },
      z.object({ queued: integer }),
    );
  invalidateExpired: SourceRefreshStore["invalidateExpired"] = (
    now,
    limit = 10,
  ) => {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 256)
      throw new Error("invalid schedule limit");
    if (!Number.isSafeInteger(now) || now < 0)
      throw new Error("invalid schedule time");
    return this.call(
      "source_refresh_invalidate",
      { limit },
      z.object({ invalidated: integer }),
    );
  };
}
