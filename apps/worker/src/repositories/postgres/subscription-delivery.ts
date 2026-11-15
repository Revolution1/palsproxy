import { z } from "@palsproxy/contracts";
import type { Bindings } from "../../types.ts";
import type { SubscriptionDeliveryStore } from "../subscription-delivery.ts";
import { rowSchema } from "./subscriptions.ts";
import { authStore } from "../identity.ts";
import { AppError } from "../../services/errors.ts";
export class PgSubscriptionDelivery implements SubscriptionDeliveryStore {
  readonly env: Bindings;
  constructor(env: Bindings) {
    this.env = env;
  }
  async call<T>(
    action: "subscription_delivery_resolve" | "subscription_delivery_template",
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
              "SELECT subscription_delivery_identity_v1($1,$2::jsonb) AS result",
              [action, JSON.stringify(input)],
            )
          )?.result,
      );
    else throw new AppError("storage_unavailable", 503, "数据库尚未配置。");
    const failure = z.object({ error: z.string() }).safeParse(raw);
    if (failure.success)
      throw new AppError("not_found", 404, "订阅链接不存在或已失效。");
    const parsed = z.object({ data: schema }).safeParse(raw);
    if (!parsed.success)
      throw new AppError("database_operation_failed", 503, "订阅响应无效。");
    return parsed.data.data;
  }
  resolve: SubscriptionDeliveryStore["resolve"] = (hash) =>
    this.call(
      "subscription_delivery_resolve",
      { hash },
      rowSchema
        .extend({
          owner_role: z.enum(["owner", "admin", "member"]),
          subscription_link_id: z.string(),
        })
        .nullable(),
    );
  template: SubscriptionDeliveryStore["template"] = (
    principal,
    kind,
    recipe_id,
    version,
  ) => {
    return this.call(
      "subscription_delivery_template",
      { principal, kind, recipe_id, version },
      z.object({ content_ciphertext: z.string() }).nullable(),
    );
  };
  limit: SubscriptionDeliveryStore["limit"] = (key, now, window, max) =>
    authStore(this.env).limit(key, now, window, max);
}
