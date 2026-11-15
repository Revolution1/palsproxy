import { z, subscriptionFailuresSchema } from "@palsproxy/contracts";
import { PgSubscriptions, historySchema } from "./subscriptions.ts";
import type {
  SubscriptionHistoryStore,
  SubscriptionFailureStore,
} from "../subscription-history-store.ts";
export class PgSubscriptionHistory extends PgSubscriptions {
  read: SubscriptionHistoryStore["read"] = (
    p,
    id,
    revision,
    cursor,
    history_id,
  ) =>
    this.call(
      "subscription_history_read",
      { id, revision, cursor, history_id },
      z.object({
        rows: z.array(historySchema),
        configurationRevision: z.number().int().nullable(),
      }),
      p,
    );
  assertCurrent: SubscriptionHistoryStore["assertCurrent"] = async (
    p,
    id,
    revision,
    checks,
    writing = false,
  ) => {
    await this.call(
      "subscription_history_assert",
      { id, revision, checks, writing },
      z.null(),
      p,
    );
  };
  record: SubscriptionFailureStore["record"] = async (p, id, action, code) => {
    await this.call(
      "subscription_failure_record",
      { id, action, code, audit_id: crypto.randomUUID() },
      z.null(),
      p,
    );
  };
  list: SubscriptionFailureStore["list"] = (p, id, cursor) =>
    this.call(
      "subscription_failures",
      { id, cursor },
      z.array(subscriptionFailuresSchema.shape.items.element),
      p,
    );
}
