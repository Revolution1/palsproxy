import {
  z,
  distributionPolicySchema,
  distributionStatusSchema,
} from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { Principal } from "../../services/principal.ts";
import type { DistributionStore } from "../distribution-store.ts";
import { AppError } from "../../services/errors.ts";
export const groupSchema = distributionPolicySchema.extend({
  id: z.string(),
  owner_id: z.string(),
  revision: z.number().int().positive(),
});
export type DistributionAction =
  | "distribution_graph"
  | "distribution_group"
  | "distribution_status"
  | "distribution_assert"
  | "distribution_set"
  | "distribution_merge";
export class PgDistribution implements DistributionStore {
  protected readScope = "sources:read";
  readonly env: Bindings;
  readonly p: Principal;
  constructor(env: Bindings, p: Principal) {
    this.env = env;
    this.p = p;
  }
  async call<T>(
    action: DistributionAction,
    input: Record<string, unknown>,
    schema: z.ZodType<T>,
    p = this.p,
  ): Promise<T> {
    const payload = { ...input, principal: p, read_scope: this.readScope };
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
              "SELECT source_distribution_v1($1,$2::jsonb,$3) AS result",
              [action, JSON.stringify(payload), p.request_id ?? null],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z
      .object({
        error: z.enum([
          "forbidden",
          "revision_conflict",
          "invalid_input",
          "storage_unavailable",
        ]),
      })
      .safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      throw new AppError(
        code,
        code === "forbidden"
          ? 403
          : code === "revision_conflict"
            ? 409
            : code === "invalid_input"
              ? 400
              : 503,
        "来源策略或授权已改变。",
      );
    }
    const result = z.object({ data: schema }).safeParse(raw);
    if (!result.success)
      throw new AppError(
        "database_operation_failed",
        503,
        "来源策略响应无效。",
      );
    return result.data.data;
  }
  group: DistributionStore["group"] = (source_id) =>
    this.call("distribution_group", { source_id }, groupSchema.nullable());
  status: DistributionStore["status"] = (group, policy) =>
    this.call(
      "distribution_status",
      { group, policy },
      distributionStatusSchema,
    );
  assertPolicyAccess: DistributionStore["assertPolicyAccess"] = async (
    p,
    group,
  ) => {
    await this.call("distribution_assert", { group }, z.null(), p);
  };
  set: DistributionStore["set"] = async (p, group, policy) => {
    await this.call(
      "distribution_set",
      { group, policy, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  merge: DistributionStore["merge"] = async (p, group, target) => {
    await this.call(
      "distribution_merge",
      { group, target, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
}
