import type { Principal } from "../services/principal.ts";

/** All dependency counts are private to the subscription owner. Alias: sub. */
export function recipeSubscriptionCount(p: Principal, binding: string) {
  return {
    sql: `(SELECT count(*) FROM subscriptions sub WHERE sub.owner_id=? AND (${binding}))`,
    args: [p.id],
  };
}
