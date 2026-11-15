import { z } from "@palsproxy/contracts";
import { PgSubscriptions } from "./subscriptions.ts";
import type { SubscriptionSourceUpdatesStore } from "../subscription-source-updates-store.ts";
export class PgSubscriptionSourceUpdates
  extends PgSubscriptions
  implements SubscriptionSourceUpdatesStore
{
  listUpdates: SubscriptionSourceUpdatesStore["listUpdates"] = (
    p,
    id,
    revision,
    time,
    key,
  ) =>
    this.call(
      "subscription_source_updates",
      { id, revision, time, key },
      z
        .array(
          z.object({
            sequence: z.number().int().safe(),
            id: z.string(),
            source_id: z.string(),
            source_name: z.string(),
            refresh_generation: z.number().int().nullable(),
            state: z.enum(["succeeded", "failed", "cancelled"]),
            finished_at: z.number().int(),
            error_code: z.string().nullable(),
            before_nodes: z.string().nullable(),
            after_nodes: z.string().nullable(),
          }),
        )
        .max(51),
      p,
    );
}
