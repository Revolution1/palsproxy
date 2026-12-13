import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SourceDeliveryStore } from "../source-delivery-store.ts";
import { validateDistributionRecord } from "../source-delivery-validation.ts";
import { AppError } from "../../services/errors.ts";
export class PgSourceDelivery implements SourceDeliveryStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  recordDistribution: SourceDeliveryStore["recordDistribution"] = async (
    principal,
    sources,
    admission,
    now,
    managed = [],
    authorization,
    routeMetadataSources = [],
  ) => {
    validateDistributionRecord(principal, sources, admission, now, managed);
    const input = { principal, sources, admission, now, managed, authorization, route_metadata_sources: routeMetadataSources };
    let raw: unknown;
    if (this.env.PG_IDENTITY_RPC)
      raw = await this.env.PG_IDENTITY_RPC.call(
        "source_delivery",
        input,
        z.unknown(),
        principal.kind === "subscription" ? undefined : principal.request_id,
      );
    else if (this.env.PG)
      raw = await this.env.PG.transaction(
        async (tx) =>
          (
            await tx.first<{ result: unknown }>(
              "SELECT source_delivery_v1($1::jsonb) AS result",
              [JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    if (
      z.object({ error: z.literal("revision_conflict") }).safeParse(raw).success
    )
      throw new AppError(
        "revision_conflict",
        409,
        "来源权限或分发策略已改变，请重试。",
      );
    if (!z.object({ data: z.null() }).safeParse(raw).success)
      throw new AppError(
        "database_operation_failed",
        503,
        "分发记录响应无效。",
      );
  };
}
