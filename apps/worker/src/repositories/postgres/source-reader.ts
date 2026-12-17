import { readProjection, snapshotRowSchema } from "../source-catalog.ts";
import { z, sourceSchema } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SourceReadActor } from "../../services/source-actor.ts";
import type { SourceReadStore } from "../../services/source-reader.ts";
import { AppError } from "../../services/errors.ts";
/** Native reads recheck current membership, Key validity and current source access. */
export class PgSourceReader implements SourceReadStore {
  readonly env: Bindings;
  readonly actor: SourceReadActor;
  constructor(env: Bindings, actor: SourceReadActor) {
    this.env = env;
    this.actor = actor;
  }
  async call<T>(
    action: "sources_list" | "source_snapshot",
    p: SourceReadActor,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    if (
      p.kind !== "session" &&
      p.kind !== "key" &&
      p.kind !== "source_refresh" &&
      p.kind !== "subscription" &&
      p.kind !== "subscription_generation"
    )
      throw new AppError(
        "database_feature_unavailable",
        503,
        "来源后台授权尚未接入。",
      );
    const requestId =
      p.kind === "source_refresh" ||
      p.kind === "subscription" ||
      p.kind === "subscription_generation"
        ? undefined
        : p.request_id;
    const payload = {
      ...input,
      principal: p,
    };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        action,
        payload,
        z.unknown(),
        requestId,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT source_read_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), requestId ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z.object({ error: z.string() }).safeParse(raw);
    if (failure.success && failure.data.error === "forbidden")
      throw new AppError("forbidden", 403, "来源访问权限已改变。");
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "来源响应无效。");
    return parsed.data.data;
  }
  list: SourceReadStore["list"] = (
    p,
    cursor,
    id,
    ownerId,
    filters = { view: "all" },
    accessMode,
  ) =>
    this.call(
      "sources_list",
      p,
      {
        ...filters,
        cursor,
        id,
        owner_id: ownerId ?? filters.owner_id,
        ...(accessMode === "member_catalog" ? { member_catalog: true } : {}),
      },
      z.array(sourceSchema.extend({ nodes: z.array(snapshotRowSchema) })
        .transform(row => ({ ...row, ...readProjection(row.nodes) }))).max(51),
    );
  snapshot: SourceReadStore["snapshot"] = (id, sourceId, previewMember) =>
    this.call(
      "source_snapshot",
      previewMember ?? this.actor,
      {
        snapshot_id: id,
        source_id: sourceId,
        ...(previewMember ? { member_catalog: true } : {}),
      },
      z
        .object({
          id: z.string(),
          sealed_nodes: z.string(),
          safe_nodes: z.string(),
        })
        .nullable(),
    );
}
