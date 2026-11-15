import { authStore } from "../identity.ts";
import { z } from "@palsproxy/contracts";
import { PgSubscriptions, receiptSchema } from "./subscriptions.ts";
import type { SubscriptionGenerationRequestStore } from "../subscription-generation-request-store.ts";
import { databaseLimitsSchema } from "../../database/config.ts";
export class PgSubscriptionGenerationRequest
  extends PgSubscriptions
  implements SubscriptionGenerationRequestStore
{
  limit: SubscriptionGenerationRequestStore["limit"] = (
    key,
    now,
    window,
    max,
  ) => authStore(this.env).limit(key, now, window, max);
  request: SubscriptionGenerationRequestStore["request"] = async (
    p,
    id,
    revision,
    requested_at,
    request_id,
  ) => {
    await this.call(
      "generation_request",
      {
        id,
        revision,
        requested_at,
        request_id,
        receipt: this.receipt,
        audit_id: crypto.randomUUID(),
      },
      z.null(),
      p,
    );
  };
  override readReceipt: SubscriptionGenerationRequestStore["readReceipt"] = (
    p,
    receipt_id,
  ) =>
    this.call(
      "generation_request_receipt",
      { receipt_id },
      receiptSchema.nullable(),
      p,
    );
  override cleanReceipts: SubscriptionGenerationRequestStore["cleanReceipts"] =
    async () => {
      await this.call(
        "generation_request_clean",
        {
          limit: databaseLimitsSchema.parse(
            JSON.parse(this.env.DATABASE_LIMITS_JSON ?? "{}"),
          ).retention_batch_rows,
        },
        z.null(),
      );
    };
}
