import { subscriptionTemplateSchema, subscriptionRoutingSchema } from "@palsproxy/contracts";
import type { SubscriptionRow } from "../repositories/subscriptions.ts";
/** Keep omitted parameters distinct from an explicit empty override map. */
export function subscriptionBinding(row: SubscriptionRow, kind: "template" | "script") {
  const recipe_id = row[`${kind}_recipe_id`];
  if (!recipe_id) return null;
  const params = row[`${kind}_params`];
  return subscriptionTemplateSchema.parse({
    recipe_id, version: row[`${kind}_version`],
    ...(params == null ? {} : { params: JSON.parse(params) }),
  });
}

export function readRouting(row: SubscriptionRow) {
  return row.routing ? subscriptionRoutingSchema.parse(JSON.parse(row.routing)) : undefined;
}
