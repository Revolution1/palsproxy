import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { IdentityAction } from "../../adapters/supabase-identity.ts";
import type { SubscriptionGenerationStore } from "../subscription-generation-store.ts";
import { rowSchema } from "./subscriptions.ts";
import { AppError } from "../../services/errors.ts";
const stateSchema = z.object({
  subscription_id: z.string(),
  status: z.enum(["pending", "succeeded", "failed"]),
  checked_revision: z.number().int().nullable(),
  checked_at: z.string().nullable(),
  error_code: z.string().nullable(),
  node_count: z.number().int().nullable(),
  fingerprint: z.string().nullable(),
  output_ciphertext: z.string().nullable(),
  last_success_at: z.string().nullable(),
});
const principalSchema = z.object({
  kind: z.literal("subscription_generation"),
  id: z.string(),
  role: z.enum(["owner", "admin", "member"]),
  subscription_id: z.string(),
  subscription_revision: z.number().int(),
  lease_token: z.string(),
});
export class PgSubscriptionGeneration implements SubscriptionGenerationStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  private async call<T>(
    action: IdentityAction,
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
              "SELECT subscription_generation_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z.object({ error: z.string() }).safeParse(raw);
    if (failure.success) {
      const code = failure.data.error;
      if (code === "forbidden")
        throw new AppError(code, 403, "生成记录访问权限已改变。");
      if (code === "usage_content_limit")
        throw new AppError(code, 409, "存储额度不足。");
      if (code === "revision_conflict")
        throw new AppError(code, 409, "生成任务已失效。");
      if (code === "invalid_input")
        throw new AppError(code, 400, "任务参数无效。");
      if (code === "database_feature_unavailable")
        throw new AppError(code, 503, "节点存储尚未接入。");
    }
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "生成响应无效。");
    return parsed.data.data;
  }
  read: SubscriptionGenerationStore["read"] = async (
    principal,
    id,
    revision,
    cursor,
  ) => {
    const result = await this.call(
      "generation_read",
      { principal, id, revision, cursor },
      z.object({
        state: z
          .object({
            status: z.string(),
            checked_revision: z.number().int().nullable(),
            checked_at: z.string().nullable(),
            last_success_at: z.string().nullable(),
            lease_until: z.number().int(),
            lease_revision: z.number().int().nullable(),
            requested_at: z.string().nullable(),
            requested_revision: z.number().int().nullable(),
          })
          .nullable(),
        items: z
          .array(
            z.object({
              sequence: z.number().int(),
              configuration_revision: z.number().int(),
              status: z.enum(["succeeded", "failed"]),
              node_count: z.number().int().nullable(),
              node_changes: z.string().nullable(),
              error_code: z.string().nullable(),
              created_at: z.string(),
            }),
          )
          .max(51),
      }),
    );
    return { ...result, state: result.state ?? undefined };
  };
  initialize: SubscriptionGenerationStore["initialize"] = async () => {
    await this.call("generation_initialize", {}, z.null());
  };
  claim: SubscriptionGenerationStore["claim"] = (limit = 5, requestedId, requestedOnly = false) => {
    if (!Number.isInteger(limit) || limit < 1 || limit > 5)
      throw new AppError("invalid_input", 400, "任务数量无效。");
    return this.call(
      "generation_claim",
      { limit, requested_id: requestedId, requested_only: requestedOnly },
      z.array(principalSchema).max(5),
    );
  };
  discard: SubscriptionGenerationStore["discard"] = (principal) =>
    this.call("generation_discard", { principal }, z.boolean());
  current: SubscriptionGenerationStore["current"] = (principal) =>
    this.call("generation_current", { principal }, stateSchema);
  snapshot: SubscriptionGenerationStore["snapshot"] = (principal) =>
    this.call("generation_snapshot", { principal }, rowSchema.nullable());
  finish: SubscriptionGenerationStore["finish"] = (principal, result, checks) =>
    this.call("generation_finish", { principal, result, checks }, z.boolean());
}
